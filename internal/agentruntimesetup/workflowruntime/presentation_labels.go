package workflowruntime

import (
	"context"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
)

func workflowUserFacingName(value, fallback string) string {
	if value = strings.TrimSpace(value); value != "" {
		return value
	}
	return fallback
}

func (a *Admission) workflowSelectionDisplayName(
	ctx context.Context,
	selection basesession.ArtifactSelection,
	fallback string,
) string {
	if a == nil || a.artifacts == nil {
		return fallback
	}

	value, err := contributionruntime.ReadArtifact(
		ctx,
		a.artifacts,
		contributionruntime.ArtifactRefForSelection(selection),
	)
	if err != nil {
		return fallback
	}

	return workflowUserFacingName(
		value.DisplayName,
		workflowUserFacingName(string(value.LogicalName), fallback),
	)
}

func (a *Admission) workflowTargetDisplayName(
	ctx context.Context,
	target workflowsessionRuntime.WorkflowTarget,
	fallback string,
) string {
	if label := strings.TrimSpace(target.DisplayName); label != "" {
		return label
	}
	if target.Tool != nil && strings.TrimSpace(target.Tool.DisplayName) != "" {
		return target.Tool.DisplayName
	}

	var selection *basesession.ArtifactSelection
	switch {
	case target.Artifact != nil:
		value := target.Artifact.Selection()
		selection = &value
	case target.ProviderTool != nil:
		value := target.ProviderTool.Artifact.Selection()
		selection = &value
	case target.NestedProgram != nil && target.NestedProgram.Artifact != nil:
		value := target.NestedProgram.Artifact.Selection()
		selection = &value
	}

	if selection == nil {
		return fallback
	}

	return a.workflowSelectionDisplayName(ctx, *selection, fallback)
}
