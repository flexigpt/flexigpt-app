package userdata

import (
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"testing"

	"github.com/flexigpt/flexigpt-app/internal/setting"
)

const testAppID = "testapp"

type testStores struct {
	settings *setting.SettingStore
	data     *Store
}

func openTestStores(
	t *testing.T,
	baseDir string,
) testStores {
	t.Helper()

	settings, err := setting.NewSettingStore(
		filepath.Join(baseDir, "settings"),
	)
	if err != nil {
		t.Fatal(err)
	}

	data, err := NewStore(
		filepath.Join(baseDir, DirectoryName),
		settings,
	)
	if err != nil {
		_ = settings.Close()
		t.Fatal(err)
	}

	stores := testStores{
		settings: settings,
		data:     data,
	}

	t.Cleanup(func() {
		_ = data.Close()
		_ = settings.Close()
	})

	return stores
}

func registerTestApp(
	t *testing.T,
	stores testStores,
	appID string,
) {
	t.Helper()

	_, err := stores.settings.RegisterApp(
		t.Context(),
		&setting.RegisterAppRequest{
			Body: &setting.RegisterAppRequestBody{
				AppID: appID,
				Name:  appID,
			},
		},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func registerTestSchema(
	t *testing.T,
	store *Store,
	appID string,
	schema Schema,
) {
	t.Helper()

	_, err := store.RegisterSchema(
		t.Context(),
		&RegisterSchemaRequest{
			AppID: appID,
			Body:  &schema,
		},
	)
	if err != nil {
		t.Fatal(err)
	}
}

func putTestDocument(
	t *testing.T,
	store *Store,
	request PutDocumentRequest,
) {
	t.Helper()

	_, err := store.PutDocument(t.Context(), &request)
	if err != nil {
		t.Fatal(err)
	}
}

func getTestDocument(
	t *testing.T,
	store *Store,
	request GetDocumentRequest,
) *Document {
	t.Helper()

	response, err := store.GetDocument(t.Context(), &request)
	if err != nil {
		t.Fatal(err)
	}

	return response.Body
}

func TestDefaultUser(t *testing.T) {
	ctx := t.Context()
	stores := openTestStores(t, t.TempDir())

	for _, request := range []*GetUserRequest{
		nil,
		{},
		{UserID: DefaultUserID},
	} {
		response, err := stores.data.GetUser(ctx, request)
		if err != nil {
			t.Fatal(err)
		}

		if *response.Body != defaultUser() {
			t.Fatalf("unexpected default user: %#v", response.Body)
		}
	}

	users, err := stores.data.GetUsers(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}

	if len(users.Body) != 1 || users.Body[0] != defaultUser() {
		t.Fatalf("unexpected initial users: %#v", users.Body)
	}

	_, err = stores.data.PutUser(ctx, &PutUserRequest{
		Body: &User{
			ID:   DefaultUserID,
			Name: "Replacement",
		},
	})

	if !errors.Is(err, ErrDefaultUser) {
		t.Fatalf("expected default user protection, got %v", err)
	}

	_, err = stores.data.GetUser(ctx, &GetUserRequest{
		UserID: "unknown",
	})

	if !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("expected missing user error, got %v", err)
	}
}

func TestSchemaRegistration(t *testing.T) {
	ctx := t.Context()
	stores := openTestStores(t, t.TempDir())

	schema := Schema{
		Name:  "packs",
		Scope: ScopeUser,
		Definition: map[string]any{
			"version": 1,
		},
	}

	request := &RegisterSchemaRequest{
		AppID: testAppID,
		Body:  &schema,
	}

	_, err := stores.data.RegisterSchema(ctx, request)
	if !errors.Is(err, ErrAppNotRegistered) {
		t.Fatalf("expected unregistered app error, got %v", err)
	}

	registerTestApp(t, stores, testAppID)

	for range 2 {
		if _, err := stores.data.RegisterSchema(ctx, request); err != nil {
			t.Fatal(err)
		}
	}

	schemas, err := stores.data.GetSchemas(ctx, &GetSchemasRequest{
		AppID: testAppID,
	})
	if err != nil {
		t.Fatal(err)
	}

	if len(schemas.Body) != 1 ||
		schemas.Body[0].Name != "packs" ||
		schemas.Body[0].Scope != ScopeUser {
		t.Fatalf("unexpected registered schemas: %#v", schemas.Body)
	}

	schema.Scope = ScopeApp

	_, err = stores.data.RegisterSchema(ctx, request)
	if !errors.Is(err, ErrSchemaConflict) {
		t.Fatalf("expected scope conflict, got %v", err)
	}

	schema.Scope = ScopeUser
	schema.CreateOnly = true

	_, err = stores.data.RegisterSchema(ctx, request)
	if !errors.Is(err, ErrSchemaConflict) {
		t.Fatalf("expected schema policy conflict, got %v", err)
	}
}

func TestDocumentReplacementAndIsolation(t *testing.T) {
	ctx := t.Context()
	stores := openTestStores(t, t.TempDir())

	for _, appID := range []string{testAppID, "another-app"} {
		registerTestApp(t, stores, appID)

		registerTestSchema(t, stores.data, appID, Schema{
			Name:  "profile",
			Scope: ScopeUser,
		})
	}

	_, err := stores.data.PutUser(ctx, &PutUserRequest{
		Body: &User{
			ID:   "alice",
			Name: "Alice",
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	get := GetDocumentRequest{
		AppID:      testAppID,
		SchemaName: "profile",
	}

	if doc := getTestDocument(t, stores.data, get); doc != nil {
		t.Fatalf("expected missing profile, got %#v", doc)
	}

	putTestDocument(t, stores.data, PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "profile",
		Body: map[string]any{
			"name":    "One",
			"removed": true,
		},
	})

	putTestDocument(t, stores.data, PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "profile",
		UserID:     DefaultUserID,
		Body: map[string]any{
			"name": "Two",
		},
	})

	doc := getTestDocument(t, stores.data, get)

	if doc == nil ||
		doc.DocumentID != DefaultDocumentID ||
		doc.UserID != DefaultUserID ||
		doc.Data["name"] != "Two" {
		t.Fatalf("unexpected profile: %#v", doc)
	}

	if _, exists := doc.Data["removed"]; exists {
		t.Fatal("document was merged instead of replaced")
	}

	get.UserID = "alice"

	if doc := getTestDocument(t, stores.data, get); doc != nil {
		t.Fatalf("data leaked across users: %#v", doc)
	}

	putTestDocument(t, stores.data, PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "profile",
		UserID:     "alice",
		Body: map[string]any{
			"name": "Alice",
		},
	})

	get.UserID = ""
	get.AppID = "another-app"

	if doc := getTestDocument(t, stores.data, get); doc != nil {
		t.Fatalf("data leaked across applications: %#v", doc)
	}

	get.AppID = testAppID

	doc = getTestDocument(t, stores.data, get)
	if doc == nil || doc.Data["name"] != "Two" {
		t.Fatalf("default profile changed: %#v", doc)
	}
}

func TestSharedAndUserCollections(t *testing.T) {
	ctx := t.Context()
	stores := openTestStores(t, t.TempDir())

	registerTestApp(t, stores, testAppID)

	for _, schema := range []Schema{
		{Name: "catalog", Scope: ScopeApp},
		{Name: "packs", Scope: ScopeUser},
		{Name: "profile", Scope: ScopeUser},
	} {
		registerTestSchema(t, stores.data, testAppID, schema)
	}

	putTestDocument(t, stores.data, PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "catalog",
		Body:       map[string]any{"title": "Shared"},
	})

	putTestDocument(t, stores.data, PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "profile",
		Body:       map[string]any{"name": "Learner"},
	})

	for i := range 25 {
		putTestDocument(t, stores.data, PutDocumentRequest{
			AppID:      testAppID,
			SchemaName: "packs",
			DocumentID: fmt.Sprintf("pack-%02d", i),
			Body:       map[string]any{"index": i},
		})
	}

	check := func(request GetDocumentsRequest, expected int) {
		t.Helper()

		response, err := stores.data.GetDocuments(ctx, &request)
		if err != nil {
			t.Fatal(err)
		}

		if len(response.Body) != expected {
			t.Fatalf(
				"request %#v: got %d documents, want %d",
				request,
				len(response.Body),
				expected,
			)
		}
	}

	check(GetDocumentsRequest{
		AppID:      testAppID,
		SchemaName: "packs",
	}, 25)

	check(GetDocumentsRequest{
		AppID: testAppID,
	}, 26)

	check(GetDocumentsRequest{
		AppID: testAppID,
		Scope: ScopeApp,
	}, 1)

	check(GetDocumentsRequest{
		AppID:      testAppID,
		SchemaName: "catalog",
	}, 1)

	_, err := stores.data.GetDocument(ctx, &GetDocumentRequest{
		AppID:      testAppID,
		SchemaName: "catalog",
		UserID:     DefaultUserID,
	})

	if !errors.Is(err, ErrScopeMismatch) {
		t.Fatalf("expected scope mismatch, got %v", err)
	}
}

func TestCreateOnlyDocuments(t *testing.T) {
	ctx := t.Context()
	stores := openTestStores(t, t.TempDir())

	registerTestApp(t, stores, testAppID)

	registerTestSchema(t, stores.data, testAppID, Schema{
		Name:       "attempts",
		Scope:      ScopeUser,
		CreateOnly: true,
	})

	request := PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "attempts",
		DocumentID: "attempt-001",
		Body: map[string]any{
			"outcome": "pass",
			"skills":  []string{"sw.variable"},
		},
	}

	putTestDocument(t, stores.data, request)
	putTestDocument(t, stores.data, request)

	request.Body["outcome"] = "fail"

	_, err := stores.data.PutDocument(ctx, &request)
	if !errors.Is(err, ErrDocumentConflict) {
		t.Fatalf("expected document conflict, got %v", err)
	}

	_, err = stores.data.DeleteDocument(ctx, &DeleteDocumentRequest{
		AppID:      testAppID,
		SchemaName: "attempts",
		DocumentID: "attempt-001",
	})

	if !errors.Is(err, ErrCreateOnly) {
		t.Fatalf("expected create-only error, got %v", err)
	}

	doc := getTestDocument(t, stores.data, GetDocumentRequest{
		AppID:      testAppID,
		SchemaName: "attempts",
		DocumentID: "attempt-001",
	})

	if doc == nil || doc.Data["outcome"] != "pass" {
		t.Fatalf("create-only document changed: %#v", doc)
	}
}

func TestDocumentPersistenceAndUnregistration(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()

	stores := openTestStores(t, dir)

	registerTestApp(t, stores, testAppID)

	registerTestSchema(t, stores.data, testAppID, Schema{
		Name:  "skill-state",
		Scope: ScopeUser,
	})

	const id = `["dsa-python","sw.variable"]`

	putTestDocument(t, stores.data, PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "skill-state",
		DocumentID: id,
		Body: map[string]any{
			"p_mastery": 0.92,
		},
	})

	if err := stores.data.Close(); err != nil {
		t.Fatal(err)
	}

	if err := stores.settings.Close(); err != nil {
		t.Fatal(err)
	}

	reopened := openTestStores(t, dir)

	get := GetDocumentRequest{
		AppID:      testAppID,
		SchemaName: "skill-state",
		DocumentID: id,
	}

	doc := getTestDocument(t, reopened.data, get)

	if doc == nil ||
		doc.DocumentID != id ||
		doc.Data["p_mastery"] != 0.92 {
		t.Fatalf("document not restored: %#v", doc)
	}

	_, err := reopened.settings.UnregisterApp(
		ctx,
		&setting.UnregisterAppRequest{
			AppID: testAppID,
		},
	)
	if err != nil {
		t.Fatal(err)
	}

	_, err = reopened.data.GetDocument(ctx, &get)
	if !errors.Is(err, ErrAppNotRegistered) {
		t.Fatalf("expected unregistered application error, got %v", err)
	}

	registerTestApp(t, reopened, testAppID)

	doc = getTestDocument(t, reopened.data, get)
	if doc == nil || doc.Data["p_mastery"] != 0.92 {
		t.Fatalf("unregistration destroyed stored data: %#v", doc)
	}

	for range 2 {
		_, err = reopened.data.DeleteDocument(ctx, &DeleteDocumentRequest{
			AppID:      testAppID,
			SchemaName: "skill-state",
			DocumentID: id,
		})
		if err != nil {
			t.Fatal(err)
		}
	}

	if doc := getTestDocument(t, reopened.data, get); doc != nil {
		t.Fatalf("document was not deleted: %#v", doc)
	}
}

func TestInvalidIdentifiers(t *testing.T) {
	ctx := t.Context()
	stores := openTestStores(t, t.TempDir())

	registerTestApp(t, stores, testAppID)

	for _, name := range []string{
		"",
		".",
		"..",
		"../settings",
		"nested/name",
		`nested\name`,
		"UPPERCASE",
		"has_underscore",
		"with space",
	} {
		_, err := stores.data.RegisterSchema(ctx, &RegisterSchemaRequest{
			AppID: testAppID,
			Body: &Schema{
				Name:  name,
				Scope: ScopeUser,
			},
		})

		if !errors.Is(err, ErrInvalidArgument) {
			t.Fatalf("schema %q: expected invalid argument, got %v", name, err)
		}
	}

	registerTestSchema(t, stores.data, testAppID, Schema{
		Name:  "packs",
		Scope: ScopeUser,
	})

	_, err := stores.data.PutDocument(ctx, &PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "packs",
		UserID:     "../alice",
		Body:       map[string]any{},
	})

	if !errors.Is(err, ErrInvalidArgument) {
		t.Fatalf("expected invalid user ID, got %v", err)
	}

	_, err = stores.data.PutUser(ctx, &PutUserRequest{
		Body: &User{
			ID:   "alice_user",
			Name: "Alice",
		},
	})
	if !errors.Is(err, ErrInvalidArgument) {
		t.Fatalf(
			"expected underscore user ID rejection, got %v",
			err,
		)
	}

	_, err = stores.data.PutDocument(ctx, &PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "packs",
		Body:       nil,
	})

	if !errors.Is(err, ErrInvalidArgument) {
		t.Fatalf("expected nil document error, got %v", err)
	}

	// Document IDs are encoded, not interpreted as filesystem paths.
	const semanticID = "../../folder/Pack:A"

	putTestDocument(t, stores.data, PutDocumentRequest{
		AppID:      testAppID,
		SchemaName: "packs",
		DocumentID: semanticID,
		Body:       map[string]any{"value": "safe"},
	})

	doc := getTestDocument(t, stores.data, GetDocumentRequest{
		AppID:      testAppID,
		SchemaName: "packs",
		DocumentID: semanticID,
	})

	if doc == nil || doc.DocumentID != semanticID {
		t.Fatalf("document ID did not round-trip: %#v", doc)
	}
}

func TestConcurrentDistinctDocuments(t *testing.T) {
	ctx := t.Context()
	stores := openTestStores(t, t.TempDir())

	registerTestApp(t, stores, testAppID)

	registerTestSchema(t, stores.data, testAppID, Schema{
		Name:  "packs",
		Scope: ScopeUser,
	})

	const count = 32

	errs := make(chan error, count)
	var wg sync.WaitGroup

	for i := range count {
		wg.Add(1)

		go func(index int) {
			defer wg.Done()

			_, err := stores.data.PutDocument(
				ctx,
				&PutDocumentRequest{
					AppID:      testAppID,
					SchemaName: "packs",
					DocumentID: fmt.Sprintf("pack-%02d", index),
					Body: map[string]any{
						"index": index,
					},
				},
			)
			if err != nil {
				errs <- err
			}
		}(i)
	}

	wg.Wait()
	close(errs)

	for err := range errs {
		t.Error(err)
	}

	response, err := stores.data.GetDocuments(
		ctx,
		&GetDocumentsRequest{
			AppID:      testAppID,
			SchemaName: "packs",
		},
	)
	if err != nil {
		t.Fatal(err)
	}

	if len(response.Body) != count {
		t.Fatalf("got %d documents, want %d", len(response.Body), count)
	}
}
