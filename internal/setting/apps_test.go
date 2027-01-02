package setting

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func assertBuiltinApps(t *testing.T, apps map[string]string) {
	t.Helper()

	for _, app := range BuiltinApps() {
		if got := apps[app.ID]; got != app.Name {
			t.Fatalf(
				"built-in app %q: got name %q, want %q",
				app.ID,
				got,
				app.Name,
			)
		}
	}
}

func TestApplicationRegistryMigration(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()

	const oldSettings = `{
		"schemaVersion": "2026-03-28",
		"appTheme": {
			"type": "dark",
			"name": "vscode"
		},
		"debug": {
			"logLLMReqResp": true,
			"disableContentStripping": false,
			"logLevel": "warn"
		}
	}`

	err := os.WriteFile(
		filepath.Join(dir, SettingsFile),
		[]byte(oldSettings),
		0o600,
	)
	if err != nil {
		t.Fatal(err)
	}

	store, err := NewSettingStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	response, err := store.GetSettings(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}

	if len(response.Body.Apps) != len(BuiltinApps()) {
		t.Fatalf(
			"unexpected application registry: %#v",
			response.Body.Apps,
		)
	}
	assertBuiltinApps(t, response.Body.Apps)

	if response.Body.AppTheme.Type != ThemeDark ||
		response.Body.AppTheme.Name != ThemeNameDark {
		t.Fatalf("existing theme changed: %#v", response.Body.AppTheme)
	}

	if !response.Body.Debug.LogLLMReqResp ||
		response.Body.Debug.LogLevel != DebugLogLevelWarn {
		t.Fatalf("existing debug settings changed: %#v", response.Body.Debug)
	}

	raw, err := store.store.GetAll(true)
	if err != nil {
		t.Fatal(err)
	}

	if raw[settingKeySchemaVersion] != SchemaVersion {
		t.Fatalf("schema version not migrated: %#v", raw)
	}

	apps, ok := raw[settingKeyApps].(map[string]any)
	if !ok {
		t.Fatalf("application registry was not persisted: %#v", raw)
	}
	if len(apps) != len(BuiltinApps()) {
		t.Fatalf("unexpected persisted applications: %#v", apps)
	}
}

func TestApplicationRegistration(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()

	store, err := NewSettingStore(dir)
	if err != nil {
		t.Fatal(err)
	}

	register := func(id, name string) {
		t.Helper()

		_, err := store.RegisterApp(ctx, &RegisterAppRequest{
			Body: &RegisterAppRequestBody{
				AppID: id,
				Name:  name,
			},
		})
		if err != nil {
			t.Fatal(err)
		}
	}

	register("sampleapp", "Sample App")
	register("otherapp", "Other App")
	register("sampleapp", "Updated Sample App")

	response, err := store.GetSettings(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}

	if len(response.Body.Apps) != len(BuiltinApps())+2 {
		t.Fatalf("unexpected applications: %#v", response.Body.Apps)
	}
	assertBuiltinApps(t, response.Body.Apps)

	if response.Body.Apps["sampleapp"] != "Updated Sample App" {
		t.Fatalf("application name not updated: %#v", response.Body.Apps)
	}

	if err := store.Close(); err != nil {
		t.Fatal(err)
	}

	store, err = NewSettingStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	registered, err := store.IsAppRegistered(ctx, "sampleapp")
	if err != nil || !registered {
		t.Fatalf("registration not persisted: registered=%v err=%v", registered, err)
	}

	for range 2 {
		_, err = store.UnregisterApp(ctx, &UnregisterAppRequest{
			AppID: "sampleapp",
		})
		if err != nil {
			t.Fatal(err)
		}
	}

	registered, err = store.IsAppRegistered(ctx, "sampleapp")
	if err != nil || registered {
		t.Fatalf("application still registered: registered=%v err=%v", registered, err)
	}

	registered, err = store.IsAppRegistered(ctx, "otherapp")
	if err != nil || !registered {
		t.Fatalf("other registration changed: registered=%v err=%v", registered, err)
	}

	_, err = store.RegisterApp(ctx, &RegisterAppRequest{
		Body: &RegisterAppRequestBody{
			AppID: "has_underscore",
			Name:  "Invalid",
		},
	})

	if !errors.Is(err, ErrInvalidArgument) {
		t.Fatalf("expected invalid app ID error, got %v", err)
	}
}

func TestBuiltinAppsAreEnsuredAtStartup(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()

	store, err := NewSettingStore(dir)
	if err != nil {
		t.Fatal(err)
	}

	_, err = store.RegisterApp(ctx, &RegisterAppRequest{
		Body: &RegisterAppRequestBody{
			AppID: BuiltinAppIDDiagrammer,
			Name:  "Custom Diagrammer",
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	_, err = store.UnregisterApp(ctx, &UnregisterAppRequest{
		AppID: BuiltinAppIDAdaptiveLearner,
	})
	if err != nil {
		t.Fatal(err)
	}

	registered, err := store.IsAppRegistered(
		ctx,
		BuiltinAppIDAdaptiveLearner,
	)
	if err != nil || registered {
		t.Fatalf(
			"built-in app should be absent before restart: registered=%v err=%v",
			registered,
			err,
		)
	}

	if err := store.Close(); err != nil {
		t.Fatal(err)
	}

	store, err = NewSettingStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	response, err := store.GetSettings(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}

	if got := response.Body.Apps[BuiltinAppIDAdaptiveLearner]; got != BuiltinAppNameAdaptiveLearner {
		t.Fatalf(
			"adaptive learner was not restored: got %q, want %q",
			got,
			BuiltinAppNameAdaptiveLearner,
		)
	}

	if got := response.Body.Apps[BuiltinAppIDDiagrammer]; got != "Custom Diagrammer" {
		t.Fatalf(
			"custom display name was overwritten: got %q",
			got,
		)
	}
}
