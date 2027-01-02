package setting

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/storeid"
)

// RegisterApp registers an application or updates its display name.
// Application documents are owned by userdata, not by settings.
func (s *SettingStore) RegisterApp(
	_ context.Context,
	request *RegisterAppRequest,
) (*RegisterAppResponse, error) {
	if request == nil || request.Body == nil {
		return nil, ErrInvalidArgument
	}

	appID := request.Body.AppID
	name := strings.TrimSpace(request.Body.Name)

	if !storeid.Valid(appID) || name == "" {
		return nil, fmt.Errorf(
			"%w: valid appId and name are required",
			ErrInvalidArgument,
		)
	}

	if err := s.store.SetKey(
		[]string{settingKeyApps, appID},
		name,
	); err != nil {
		return nil, fmt.Errorf("register application %q: %w", appID, err)
	}

	return &RegisterAppResponse{}, nil
}

// UnregisterApp removes the application from the registry.
//
// Stored schemas and documents are intentionally preserved.
func (s *SettingStore) UnregisterApp(
	_ context.Context,
	request *UnregisterAppRequest,
) (*UnregisterAppResponse, error) {
	if request == nil || !storeid.Valid(request.AppID) {
		return nil, ErrInvalidArgument
	}

	if err := s.store.DeleteKey(
		[]string{settingKeyApps, request.AppID},
	); err != nil {
		return nil, fmt.Errorf(
			"unregister application %q: %w",
			request.AppID,
			err,
		)
	}

	return &UnregisterAppResponse{}, nil
}

// IsAppRegistered implements the application registry contract
// consumed by userdata.
func (s *SettingStore) IsAppRegistered(
	_ context.Context,
	appID string,
) (bool, error) {
	if !storeid.Valid(appID) {
		return false, ErrInvalidArgument
	}

	raw, err := s.store.GetAll(false)
	if err != nil {
		return false, fmt.Errorf("read application registry: %w", err)
	}

	apps, ok := raw[settingKeyApps].(map[string]any)
	if !ok {
		return false, errors.New("invalid application registry")
	}

	value, exists := apps[appID]
	if !exists {
		return false, nil
	}

	name, ok := value.(string)
	if !ok || strings.TrimSpace(name) == "" {
		return false, fmt.Errorf(
			"invalid registration for application %q",
			appID,
		)
	}

	return true, nil
}
