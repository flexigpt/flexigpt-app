package workflowruntime

import (
	"context"
	"errors"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func validateWorkflowBindingSelections(
	document workflowv1.WorkflowDocument,
	values map[string]basesession.ArtifactSelection,
) error {
	for name, selection := range values {
		binding, found := document.Bindings[name]
		if !found {
			return fmt.Errorf(
				"workflow binding %q is not declared",
				name,
			)
		}
		if !binding.AllowOverride {
			return fmt.Errorf(
				"workflow binding %q does not allow caller replacement",
				name,
			)
		}
		if err := basesession.ValidateArtifactSelection(selection); err != nil {
			return err
		}
	}
	return nil
}

func workflowBindingPlanIndex(
	values []workflowAPI.BindingPlan,
) map[string]workflowAPI.BindingPlan {
	output := make(map[string]workflowAPI.BindingPlan, len(values))
	for _, value := range values {
		output[value.Name] = value
	}
	return output
}

func (a *Admission) bindInvocationBinding(
	ctx context.Context,
	document workflowv1.WorkflowDocument,
	targetPlan workflowAPI.TargetPlan,
	closure *workflowAdmissionClosure,
	bindings map[string]basesession.ArtifactSelection,
	plans map[string]workflowAPI.BindingPlan,
) (workflowsessionRuntime.WorkflowTarget, error) {
	source := targetPlan.Target
	binding, found := document.Bindings[source.Binding]
	if !found {
		return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
			"workflow target %q references unknown binding %q",
			targetPlan.Name,
			source.Binding,
		)
	}
	if binding.Kind != source.Kind {
		return workflowsessionRuntime.WorkflowTarget{}, errors.New(
			"workflow target kind differs from its callable binding",
		)
	}

	effective := source
	effective.Binding = ""
	if effective.Interface == nil {
		effective.Interface = binding.Interface
	}

	var pin basesession.ArtifactPin
	if selected, overridden := bindings[source.Binding]; overridden {
		if !binding.AllowOverride {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"workflow binding %q does not allow caller replacement",
				source.Binding,
			)
		}
		value, err := contributionruntime.PinArtifactSelection(
			ctx,
			a.artifacts,
			selected,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		pin = value
	} else {
		plan, found := plans[source.Binding]
		if !found || plan.Default == nil {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: workflow binding %q requires a caller selection",
				ErrBindingUnavailable,
				source.Binding,
			)
		}
		if plan.Default.Target.Kind != source.Kind {
			return workflowsessionRuntime.WorkflowTarget{}, errors.New(
				"workflow binding default kind differs from target kind",
			)
		}
		ref, found := workflowTargetArtifactRef(*plan.Default)
		if !found {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: workflow binding %q default has no source-backed Artifact",
				ErrBindingUnavailable,
				source.Binding,
			)
		}
		value, err := a.pinClosureArtifact(ctx, closure, ref)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		pin = value
	}

	switch effective.Kind {
	case workflowv1.TargetAgent:
		return finalizeWorkflowTarget(
			document,
			effective,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetAgent,
				Artifact: &pin,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
				DeclarationPath: targetPlan.Path,
			},
		)

	case workflowv1.TargetModel:
		return finalizeWorkflowTarget(
			document,
			effective,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetModel,
				Artifact: &pin,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
				DeclarationPath: targetPlan.Path,
			},
		)

	default:
		return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
			"%w: binding %q currently supports only model and agent targets",
			ErrBindingUnavailable,
			source.Binding,
		)
	}
}
