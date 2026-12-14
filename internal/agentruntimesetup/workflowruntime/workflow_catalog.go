package workflowruntime

import (
	"context"
	"errors"
	"sort"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/catalog"
	catalogModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/catalog/model"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/declaration"
)

// ArtifactWorkflowCatalog projects installed Workflow Artifacts into the
// application discovery contract. It remains setup-owned and exposes no
// Artifact Store dependency to WorkflowSession Runtime.
type ArtifactWorkflowCatalog struct {
	roots           root.API
	catalog         catalog.API
	artifacts       artifact.API
	defaultWorkflow basesession.ArtifactSelection
}

func NewArtifactWorkflowCatalog(
	roots root.API,
	cat catalog.API,
	artifacts artifact.API,
	defaultWorkflow basesession.ArtifactSelection,
) (*ArtifactWorkflowCatalog, error) {
	if roots == nil || cat == nil || artifacts == nil {
		return nil, errors.New(
			"workflow artifact catalog dependencies are incomplete",
		)
	}
	if err := basesession.ValidateArtifactSelection(defaultWorkflow); err != nil {
		return nil, err
	}

	return &ArtifactWorkflowCatalog{
		roots:           roots,
		catalog:         cat,
		artifacts:       artifacts,
		defaultWorkflow: defaultWorkflow,
	}, nil
}

func (c *ArtifactWorkflowCatalog) ListWorkflowOptions(
	ctx context.Context,
) ([]WorkflowCatalogOption, error) {
	if c == nil || c.roots == nil || c.catalog == nil || c.artifacts == nil {
		return nil, errors.New("workflow artifact catalog is unavailable")
	}

	rootValues, err := c.roots.List(ctx)
	if err != nil {
		return nil, err
	}
	sort.Slice(rootValues, func(left, right int) bool {
		return rootValues[left].ID < rootValues[right].ID
	})

	refs := make([]artifactModel.ArtifactRef, 0)
	seen := make(map[artifactModel.ArtifactRef]struct{})
	for _, rootValue := range rootValues {
		entries, listErr := c.catalog.ListByRoot(
			ctx,
			rootValue.ID,
			catalogModel.ListOptions{},
		)
		if listErr != nil {
			return nil, listErr
		}
		for _, entry := range entries {
			if entry.Kind != artifactModel.ArtifactKind(
				declaration.TypeWorkflow,
			) {
				continue
			}
			ref := entry.Ref()
			if _, duplicate := seen[ref]; duplicate {
				continue
			}
			seen[ref] = struct{}{}
			refs = append(refs, ref)
		}
	}
	sort.Slice(refs, func(left, right int) bool {
		if refs[left].RootID != refs[right].RootID {
			return refs[left].RootID < refs[right].RootID
		}
		return refs[left].ArtifactID < refs[right].ArtifactID
	})

	values, err := c.artifacts.GetMany(ctx, refs)
	if err != nil {
		return nil, err
	}
	if len(values) != len(refs) {
		return nil, errors.New(
			"workflow artifact catalog returned an unexpected artifact count",
		)
	}

	options := make([]WorkflowCatalogOption, 0, len(values)+1)
	defaultFound := false
	for index, value := range values {
		if value.Ref() != refs[index] {
			return nil, errors.New(
				"workflow artifact catalog returned another artifact",
			)
		}
		if value.Kind != artifactModel.ArtifactKind(
			declaration.TypeWorkflow,
		) {
			return nil, errors.New(
				"workflow artifact catalog changed artifact kind during enumeration",
			)
		}

		option := workflowCatalogOptionFromArtifact(
			value,
			c.defaultWorkflow,
		)
		if option.IsDefault {
			defaultFound = true
		}
		options = append(options, option)
	}
	if !defaultFound {
		// Catalog indexing can lag built-in hydration. The configured default
		// is an application dependency, so check its Artifact directly before
		// presenting it as unavailable.
		defaultRef := artifactModel.ArtifactRef{
			RootID: rootModel.RootID(
				c.defaultWorkflow.RootID,
			),
			ArtifactID: artifactModel.ArtifactID(
				c.defaultWorkflow.ArtifactID,
			),
		}
		defaultValues, defaultErr := c.artifacts.GetMany(
			ctx,
			[]artifactModel.ArtifactRef{defaultRef},
		)
		if defaultErr == nil && len(defaultValues) == 1 {
			value := defaultValues[0]
			if value.Ref() == defaultRef &&
				value.Kind == artifactModel.ArtifactKind(
					declaration.TypeWorkflow,
				) {
				option := workflowCatalogOptionFromArtifact(
					value,
					c.defaultWorkflow,
				)
				option.IsDefault = true
				options = append(options, option)
				defaultFound = true
			}
		}
	}
	if !defaultFound {
		options = append(options, WorkflowCatalogOption{
			Workflow:           c.defaultWorkflow,
			DisplayName:        "Default Workflow",
			Availability:       WorkflowOptionAvailabilityUnavailable,
			AvailabilityReason: "Configured default Workflow is unavailable.",
			IsDefault:          true,
		})
	}

	sort.Slice(options, func(left, right int) bool {
		if options[left].IsDefault != options[right].IsDefault {
			return options[left].IsDefault
		}
		leftName := strings.ToLower(options[left].DisplayName)
		rightName := strings.ToLower(options[right].DisplayName)
		if leftName != rightName {
			return leftName < rightName
		}
		return options[left].Workflow.CanonicalKey() <
			options[right].Workflow.CanonicalKey()
	})
	return options, nil
}

func workflowCatalogOptionFromArtifact(
	value artifactModel.Artifact,
	defaultWorkflow basesession.ArtifactSelection,
) WorkflowCatalogOption {
	selection := basesession.ArtifactSelection{
		RootID:           string(value.RootID),
		ArtifactID:       string(value.ID),
		ExpectedRevision: value.Revision,
	}
	if value.ResolvedDefinition != nil {
		selection.ExpectedDigest = string(*value.ResolvedDefinition)
	}

	availability := WorkflowOptionAvailabilityAvailable
	reason := ""
	switch {
	case value.State != artifactModel.StateAvailable:
		availability = WorkflowOptionAvailabilityUnavailable
		reason = "Workflow is unavailable."
	case !value.Enabled:
		availability = WorkflowOptionAvailabilityUnavailable
		reason = "Workflow is disabled."
	case value.ResolvedDefinition == nil ||
		strings.TrimSpace(string(*value.ResolvedDefinition)) == "":
		availability = WorkflowOptionAvailabilityUnavailable
		reason = "Workflow has no current definition."
	}

	displayName := strings.TrimSpace(value.DisplayName)
	if displayName == "" {
		displayName = strings.TrimSpace(string(value.LogicalName))
	}
	if displayName == "" {
		displayName = workflowDisplayName
	}

	return WorkflowCatalogOption{
		Workflow:           selection,
		DisplayName:        displayName,
		Availability:       availability,
		AvailabilityReason: reason,
		IsDefault: value.RootID == rootModel.RootID(defaultWorkflow.RootID) &&
			value.ID == artifactModel.ArtifactID(defaultWorkflow.ArtifactID),
	}
}
