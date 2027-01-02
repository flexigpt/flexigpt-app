package setting

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

// BuiltinApp describes one application that the host always registers.
type BuiltinApp struct {
	ID   string
	Name string
}

// Built-in application IDs and their default display names.
const (
	BuiltinAppIDGenericSession    = "genericsession"
	BuiltinAppIDReviewer          = "reviewer"
	BuiltinAppIDDiagrammer        = "diagrammer"
	BuiltinAppIDAdaptiveLearner   = "adaptivelearner"
	BuiltinAppNameGenericSession  = "Generic Session"
	BuiltinAppNameReviewer        = "Reviewer"
	BuiltinAppNameDiagrammer      = "Diagrammer"
	BuiltinAppNameAdaptiveLearner = "Adaptive Learner"
)

var builtinApps = [...]BuiltinApp{
	{
		ID:   BuiltinAppIDGenericSession,
		Name: BuiltinAppNameGenericSession,
	},
	{
		ID:   BuiltinAppIDReviewer,
		Name: BuiltinAppNameReviewer,
	},
	{
		ID:   BuiltinAppIDDiagrammer,
		Name: BuiltinAppNameDiagrammer,
	},
	{
		ID:   BuiltinAppIDAdaptiveLearner,
		Name: BuiltinAppNameAdaptiveLearner,
	},
}

// BuiltinApps returns a copy of the host application registrations.
func BuiltinApps() []BuiltinApp {
	apps := make([]BuiltinApp, len(builtinApps))
	copy(apps, builtinApps[:])
	return apps
}

// EnsureBuiltinApps adds absent or blank built-in application registrations.
//
// Existing non-empty display names are preserved. This method is called from
// Migrate, which runs each time a SettingStore starts.
func (s *SettingStore) EnsureBuiltinApps(ctx context.Context) error {
	if s == nil || s.store == nil {
		return errors.New("settings store is not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}

	response, err := s.GetSettings(ctx, nil)
	if err != nil {
		return fmt.Errorf("get settings for built-in applications: %w", err)
	}
	if response == nil || response.Body == nil {
		return errors.New("get settings: empty response body")
	}

	for _, app := range builtinApps {
		if err := ctx.Err(); err != nil {
			return err
		}

		existingName, exists := response.Body.Apps[app.ID]
		if exists && strings.TrimSpace(existingName) != "" {
			continue
		}

		_, err := s.RegisterApp(ctx, &RegisterAppRequest{
			Body: &RegisterAppRequestBody{
				AppID: app.ID,
				Name:  app.Name,
			},
		})
		if err != nil {
			return fmt.Errorf(
				"ensure built-in application %q: %w",
				app.ID,
				err,
			)
		}
	}

	return nil
}
