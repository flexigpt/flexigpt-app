// Package workflowpreferences persists the optional application-level
// explicit default Workflow selection. Effective fallback selection remains
// in workflow runtime setup.
package workflowpreferences

import (
	"context"
	"fmt"

	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/overlay"
	overlayModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/overlay/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const schemaVersion = "v1"

const preferencesNamespace overlayModel.Namespace = "workflow.preferences"

// StoreNamespaces returns the Store-scoped namespaces owned by this package.
func StoreNamespaces() []overlayModel.Namespace {
	return []overlayModel.Namespace{preferencesNamespace}
}

type payload struct {
	Workflow *artifactModel.ArtifactRef `json:"workflow,omitempty"`
}

// Store owns only explicit Workflow preference persistence. Current Artifact
// availability checks and built-in fallback selection remain outside it.
type Store struct {
	overlays overlay.StoreAPI
}

func New(
	overlays overlay.StoreAPI,
) (*Store, error) {
	if overlays == nil {
		return nil, fmt.Errorf(
			"%w: Workflow preference overlay store is required",
			storeSpec.ErrInvalid,
		)
	}
	return &Store{overlays: overlays}, nil
}

// GetDefaultWorkflow returns the explicit user selection. A nil result means
// that callers must resolve the application built-in fallback by logical name.
func (s *Store) GetDefaultWorkflow(
	ctx context.Context,
) (*artifactModel.ArtifactRef, error) {
	record, found, err := s.overlays.GetStoreOverlay(
		ctx,
		preferencesNamespace,
	)
	if err != nil || !found {
		return nil, err
	}

	var value payload
	if err := jsonutil.DecodeCanonicalObjectExactInto(
		record.Payload,
		&value,
		storeSpec.MaxLocalDataBytes,
	); err != nil {
		return nil, fmt.Errorf(
			"%w: decode Workflow default preference: %w",
			storeSpec.ErrInvalid,
			err,
		)
	}
	if value.Workflow == nil {
		return nil, nil
	}
	if err := value.Workflow.Validate(); err != nil {
		return nil, err
	}

	output := *value.Workflow
	return &output, nil
}

// SetDefaultWorkflow saves one explicit user selection. A nil value clears
// the override and restores logical-name fallback selection.
func (s *Store) SetDefaultWorkflow(
	ctx context.Context,
	workflow *artifactModel.ArtifactRef,
) error {
	if workflow != nil {
		if err := workflow.Validate(); err != nil {
			return err
		}
	}

	current, found, err := s.overlays.GetStoreOverlay(
		ctx,
		preferencesNamespace,
	)
	if err != nil {
		return err
	}
	if workflow == nil {
		if !found {
			return nil
		}
		return s.overlays.DeleteStoreOverlay(
			ctx,
			preferencesNamespace,
			current.Revision,
		)
	}

	copyValue := *workflow
	raw, err := jsonutil.MarshalCanonicalObject(
		payload{Workflow: &copyValue},
		storeSpec.MaxLocalDataBytes,
	)
	if err != nil {
		return err
	}

	expectedRevision := uint64(0)
	if found {
		expectedRevision = current.Revision
	}
	_, err = s.overlays.PutStoreOverlay(
		ctx,
		overlayModel.StorePutRequest{
			Namespace:        preferencesNamespace,
			SchemaVersion:    schemaVersion,
			Payload:          raw,
			ExpectedRevision: expectedRevision,
		},
	)
	return err
}
