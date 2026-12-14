package workflowruntime

import (
	"context"
	"errors"
	"fmt"
	"sort"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	catalogModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/catalog/model"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/declaration"
)

var ErrDefaultWorkflowUnavailable = errors.New(
	"no enabled default Workflow is available",
)

// WorkflowDefaultPreferenceReader provides only the user-configured default.
// It does not provide a built-in fallback Artifact ID because that ID is not
// stable across installations.
type WorkflowDefaultPreferenceReader interface {
	GetDefaultWorkflow(
		ctx context.Context,
	) (*artifactModel.ArtifactRef, error)
}

// WorkflowDefaultResolver resolves one current selectable Workflow for new
// Sessions. Explicit user preference wins when it remains available. The
// application fallback is resolved by stable logical identity.
type WorkflowDefaultResolver interface {
	ResolveDefaultWorkflow(
		ctx context.Context,
	) (*basesession.ArtifactSelection, error)
}

type workflowIdentityFinder interface {
	FindByIdentity(
		ctx context.Context,
		rootID rootModel.RootID,
		kind artifactModel.ArtifactKind,
		name storeSpec.LogicalName,
		options catalogModel.ListOptions,
	) ([]catalogModel.Entry, error)
}

type workflowArtifactReader interface {
	Get(
		ctx context.Context,
		ref artifactModel.ArtifactRef,
	) (artifactModel.Artifact, error)
}

// DefaultWorkflowSelector owns application-level default selection. It does
// not persist fallback Artifact IDs. A new installation can therefore create
// a new Artifact UUID while retaining the stable built-in logical name.
type DefaultWorkflowSelector struct {
	catalog     workflowIdentityFinder
	artifacts   workflowArtifactReader
	preferences WorkflowDefaultPreferenceReader

	fallbackRoot rootModel.RootID
	fallbackName storeSpec.LogicalName
}

func NewDefaultWorkflowSelector(
	catalog workflowIdentityFinder,
	artifacts workflowArtifactReader,
	preferences WorkflowDefaultPreferenceReader,
	fallbackRoot rootModel.RootID,
	fallbackName storeSpec.LogicalName,
) (*DefaultWorkflowSelector, error) {
	if catalog == nil || artifacts == nil {
		return nil, errors.New(
			"default Workflow selector dependencies are incomplete",
		)
	}
	if err := fallbackRoot.Validate(); err != nil {
		return nil, err
	}
	if err := fallbackName.Validate(); err != nil {
		return nil, err
	}
	return &DefaultWorkflowSelector{
		catalog:      catalog,
		artifacts:    artifacts,
		preferences:  preferences,
		fallbackRoot: fallbackRoot,
		fallbackName: fallbackName,
	}, nil
}

func (s *DefaultWorkflowSelector) ResolveDefaultWorkflow(
	ctx context.Context,
) (*basesession.ArtifactSelection, error) {
	if s == nil {
		return nil, errors.New("default Workflow selector is unavailable")
	}
	if s.preferences != nil {
		preferred, err := s.preferences.GetDefaultWorkflow(ctx)
		if err != nil {
			return nil, err
		}
		if preferred != nil {
			selection, available, selectErr := s.availableSelection(
				ctx,
				*preferred,
			)
			if selectErr != nil {
				return nil, selectErr
			}
			if available {
				return selection, nil
			}
		}
	}
	return s.ResolveFallbackWorkflow(ctx)
}

// ResolveFallbackWorkflow resolves the built-in fallback by logical name. It
// is separate so ordinary-message behavior can remain bound to base even when
// a future user preference selects a process Workflow.
func (s *DefaultWorkflowSelector) ResolveFallbackWorkflow(
	ctx context.Context,
) (*basesession.ArtifactSelection, error) {
	if s == nil {
		return nil, errors.New("default Workflow selector is unavailable")
	}

	entries, err := s.catalog.FindByIdentity(
		ctx,
		s.fallbackRoot,
		artifactModel.ArtifactKind(declaration.TypeWorkflow),
		s.fallbackName,
		catalogModel.ListOptions{},
	)
	if err != nil {
		return nil, err
	}
	sort.Slice(entries, func(left, right int) bool {
		if entries[left].RootID != entries[right].RootID {
			return entries[left].RootID < entries[right].RootID
		}
		return entries[left].ID < entries[right].ID
	})

	for _, entry := range entries {
		if entry.LogicalName != s.fallbackName {
			continue
		}
		selection, available, selectErr := s.availableSelection(
			ctx,
			entry.Ref(),
		)
		if selectErr != nil {
			return nil, selectErr
		}
		if available {
			return selection, nil
		}
	}

	return nil, fmt.Errorf(
		"%w: built-in Workflow %q",
		ErrDefaultWorkflowUnavailable,
		s.fallbackName,
	)
}

func (s *DefaultWorkflowSelector) availableSelection(
	ctx context.Context,
	ref artifactModel.ArtifactRef,
) (*basesession.ArtifactSelection, bool, error) {
	if err := ref.Validate(); err != nil {
		return nil, false, err
	}

	record, err := s.artifacts.Get(ctx, ref)
	if err != nil {
		switch {
		case errors.Is(err, storeSpec.ErrArtifactNotFound),
			errors.Is(err, storeSpec.ErrRootNotFound),
			errors.Is(err, storeSpec.ErrRetired):
			return nil, false, nil
		default:
			return nil, false, err
		}
	}
	if record.Ref() != ref {
		return nil, false, errors.New(
			"default Workflow lookup returned another Artifact",
		)
	}
	if record.Kind != artifactModel.ArtifactKind(declaration.TypeWorkflow) ||
		record.State != artifactModel.StateAvailable ||
		!record.Enabled ||
		record.ResolvedDefinition == nil {
		return nil, false, nil
	}

	selection := basesession.ArtifactSelection{
		RootID:           string(record.RootID),
		ArtifactID:       string(record.ID),
		ExpectedRevision: record.Revision,
		ExpectedDigest:   string(*record.ResolvedDefinition),
	}
	if err := basesession.ValidateArtifactSelection(selection); err != nil {
		return nil, false, err
	}
	return &selection, true, nil
}
