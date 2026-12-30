package model

import (
	"fmt"
	"time"

	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
)

type Summary struct {
	ID             SourceID             `json:"id"`
	RootID         rootModel.RootID     `json:"rootID"`
	RootStorageKey storeSpec.StorageKey `json:"rootStorageKey"`
	StorageKey     storeSpec.StorageKey `json:"storageKey"`
	Kind           SourceKind           `json:"kind"`
	DisplayName    string               `json:"displayName"`
	Enabled        bool                 `json:"enabled"`
	Discovery      DiscoverySpec        `json:"discovery"`
	Health         SourceHealth         `json:"health"`
	Revision       uint64               `json:"revision"`
	CreatedAt      time.Time            `json:"createdAt"`
	ModifiedAt     time.Time            `json:"modifiedAt"`
	RetiredAt      *time.Time           `json:"retiredAt,omitempty"`
}

func (s Summary) Validate() error {
	if err := s.RootID.Validate(); err != nil {
		return err
	}
	if err := s.RootStorageKey.Validate(); err != nil {
		return err
	}
	if err := s.ID.Validate(); err != nil {
		return err
	}
	if err := s.StorageKey.Validate(); err != nil {
		return err
	}

	if err := s.Kind.Validate(); err != nil {
		return err
	}
	if err := storeSpec.ValidateRequiredText(
		"source display name",
		s.DisplayName,
		storeSpec.MaxDisplayNameBytes,
	); err != nil {
		return err
	}
	if err := s.Discovery.Validate(); err != nil {
		return fmt.Errorf("source discovery: %w", err)
	}
	if err := s.Health.Effective(s.Revision).Validate(); err != nil {
		return fmt.Errorf("source health: %w", err)
	}
	if s.Revision == 0 {
		return fmt.Errorf("%w: source revision must be greater than zero", storeSpec.ErrInvalid)
	}
	if s.CreatedAt.IsZero() || s.ModifiedAt.IsZero() {
		return fmt.Errorf("%w: source timestamps are required", storeSpec.ErrInvalid)
	}
	if s.ModifiedAt.Before(s.CreatedAt) {
		return fmt.Errorf("%w: source modified time precedes creation", storeSpec.ErrInvalid)
	}
	if s.RetiredAt != nil {
		if s.RetiredAt.IsZero() ||
			s.RetiredAt.Before(s.CreatedAt) ||
			s.RetiredAt.Before(s.ModifiedAt) {
			return fmt.Errorf("%w: source retirement time is invalid", storeSpec.ErrInvalid)
		}
		if s.Enabled {
			return fmt.Errorf("%w: retired source cannot be enabled", storeSpec.ErrInvalid)
		}
	}
	return nil
}

func (s Summary) Clone() Summary {
	output := s
	output.Discovery = s.Discovery.Clone()
	output.Health = s.Health.Clone()
	if s.RetiredAt != nil {
		retiredAt := *s.RetiredAt
		output.RetiredAt = &retiredAt
	}
	return output
}
