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

const wildcardContextForm = "*"

func (a *Admission) workflowOwnerModel(
	ctx context.Context,
	defaults *basesession.InvocationDefaults,
) (*basesession.ArtifactPin, error) {
	if defaults != nil {
		if defaults.Model != nil {
			pin, err := contributionruntime.PinArtifactSelection(
				ctx,
				a.artifacts,
				*defaults.Model,
			)
			if err != nil {
				return nil, err
			}
			return &pin, nil
		}

		if defaults.Agent != nil {
			if a.invocations == nil {
				return nil, ErrBindingUnavailable
			}
			agent, err := contributionruntime.PinArtifactSelection(
				ctx,
				a.artifacts,
				*defaults.Agent,
			)
			if err != nil {
				return nil, err
			}
			model, err := a.invocations.ResolveWorkflowAgentOwnerModel(ctx, agent)
			if err == nil {
				return &model, nil
			}
			if !errors.Is(err, ErrAgentModelUnavailable) {
				return nil, err
			}
		}
	}

	selection, err := a.applicationDefaultModel(ctx)
	if err != nil {
		return nil, err
	}
	if selection == nil {
		return nil, nil
	}
	m, err := contributionruntime.PinArtifactSelection(
		ctx,
		a.artifacts,
		*selection,
	)
	if err != nil {
		return nil, err
	}
	return &m, nil
}

// prepareRequirement preserves root requirements as named prerequisites.
// It does not create a callable target, WorkItem, direct target plan, or
// generic callable capability fact.
func (a *Admission) prepareRequirement(
	ctx context.Context,
	requirement workflowAPI.TargetPlan,
	closure *workflowAdmissionClosure,
) (workflowsessionRuntime.WorkflowRequirementFact, error) {
	target := requirement.Target
	result := workflowsessionRuntime.WorkflowRequirementFact{
		Name: requirement.Name,
	}

	switch target.Kind {
	case workflowv1.TargetModel:
		if a.invocations == nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, ErrBindingUnavailable
		}
		pin, err := a.pinInvocationTarget(ctx, requirement, closure)
		if err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		if err := a.invocations.AdmitWorkflowModelTarget(ctx, pin); err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		result.Kind = workflowsessionRuntime.WorkflowTargetModel
		result.Artifact = &pin

	case workflowv1.TargetAgent:
		if a.invocations == nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, ErrBindingUnavailable
		}
		pin, err := a.pinInvocationTarget(ctx, requirement, closure)
		if err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		if err := a.invocations.AdmitWorkflowAgentTarget(ctx, pin); err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		result.Kind = workflowsessionRuntime.WorkflowTargetAgent
		result.Artifact = &pin

	case workflowv1.TargetTool:
		ref, err := requireWorkflowTargetArtifactRef(
			requirement,
			"tool requirement",
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		pin, err := a.pinClosureArtifact(ctx, closure, ref)
		if err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		if target.Server != nil {
			if a.mcpTools == nil {
				return workflowsessionRuntime.WorkflowRequirementFact{}, ErrBindingUnavailable
			}
			if _, err := a.mcpTools.PrepareDirectMCPTool(
				ctx,
				pin,
				target.Ref,
			); err != nil {
				return workflowsessionRuntime.WorkflowRequirementFact{}, err
			}
			result.Kind = workflowsessionRuntime.WorkflowTargetMCPTool
		} else {
			if a.tools == nil {
				return workflowsessionRuntime.WorkflowRequirementFact{}, fmt.Errorf(
					"%w: tool requirement %q requires a direct Tool preparer",
					ErrBindingUnavailable,
					requirement.Name,
				)
			}
			providerManaged, err := a.tools.IsProviderManagedTool(
				ctx,
				pin,
			)
			if err != nil {
				return workflowsessionRuntime.WorkflowRequirementFact{}, err
			}
			result.Kind = workflowsessionRuntime.WorkflowTargetTool
			if providerManaged {
				result.Kind = workflowsessionRuntime.WorkflowTargetProviderTool
			}
		}
		result.Artifact = &pin

	case workflowv1.TargetWorkflow:
		ref, err := requireWorkflowTargetArtifactRef(
			requirement,
			"nested workflow requirement",
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		if _, found := closure.workflow(ref); !found {
			return workflowsessionRuntime.WorkflowRequirementFact{}, fmt.Errorf(
				"%w: nested workflow requirement %q is absent from the static artifact closure",
				ErrBindingUnavailable,
				requirement.Name,
			)
		}
		pin, err := a.pinClosureArtifact(ctx, closure, ref)
		if err != nil {
			return workflowsessionRuntime.WorkflowRequirementFact{}, err
		}
		result.Kind = workflowsessionRuntime.WorkflowTargetWorkflow
		result.Artifact = &pin

	default:
		return workflowsessionRuntime.WorkflowRequirementFact{}, fmt.Errorf(
			"%w: unsupported workflow requirement kind %q",
			ErrBindingUnavailable,
			target.Kind,
		)
	}

	if err := result.Validate(); err != nil {
		return workflowsessionRuntime.WorkflowRequirementFact{}, err
	}
	return result, nil
}

func (a *Admission) prepareBoundTarget(
	ctx context.Context,
	targetPlan workflowAPI.TargetPlan,
	target workflowsessionRuntime.WorkflowTarget,
) (
	workflowsessionRuntime.WorkflowTarget,
	WorkflowInvocationTargetCapabilities,
	error,
) {
	var transport WorkflowInvocationTargetCapabilities

	switch target.Kind {
	case workflowsessionRuntime.WorkflowTargetModel:
		if a.invocations == nil || target.Artifact == nil {
			return workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{}, fmt.Errorf(
					"%w: model target %q has no invocation adapter",
					ErrBindingUnavailable,
					targetPlan.Name,
				)
		}
		transport = a.invocations.ModelInvocationCapabilities()

	case workflowsessionRuntime.WorkflowTargetAgent:
		if a.invocations == nil || target.Artifact == nil {
			return workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{}, fmt.Errorf(
					"%w: agent target %q has no invocation adapter",
					ErrBindingUnavailable,
					targetPlan.Name,
				)
		}

		transport = a.invocations.AgentInvocationCapabilities()

	case workflowsessionRuntime.WorkflowTargetTool,
		workflowsessionRuntime.WorkflowTargetMCPTool:
		transport = workflowToolTransport()
		target.KeyedCapable = false

	case workflowsessionRuntime.WorkflowTargetProviderTool:
		if target.ProviderTool == nil || a.invocations == nil {
			return workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{}, fmt.Errorf(
					"%w: provider-managed tool target %q has no model owner",
					ErrBindingUnavailable,
					targetPlan.Name,
				)
		}
		transport = a.invocations.ModelInvocationCapabilities()

	case workflowsessionRuntime.WorkflowTargetWorkflow:
		transport = WorkflowInvocationTargetCapabilities{
			Modes: []workflowsessionRuntime.WorkflowCallMode{
				workflowsessionRuntime.WorkflowCallModeInvoke,
				workflowsessionRuntime.WorkflowCallModeStart,
			},
			ContextForms:      []string{wildcardContextForm},
			InputPorts:        true,
			OutputPorts:       true,
			StreamOutputPorts: true,
		}

	default:
		return workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{}, fmt.Errorf(
				"%w: unsupported target kind %q",
				ErrBindingUnavailable,
				target.Kind,
			)
	}

	if err := transport.Validate(); err != nil {
		return workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{}, err
	}

	target.DisplayName = a.workflowTargetDisplayName(
		ctx,
		target,
		workflowParticipantDisplayName(
			targetPlan.Name,
			workflowParticipantKindForTarget(target.Kind),
		),
	)
	return target, transport, nil
}

func workflowToolTransport() WorkflowInvocationTargetCapabilities {
	return WorkflowInvocationTargetCapabilities{
		Modes: []workflowsessionRuntime.WorkflowCallMode{
			workflowsessionRuntime.WorkflowCallModeInvoke,
			workflowsessionRuntime.WorkflowCallModeStart,
		},
		ContextForms:      nil,
		InputPorts:        false,
		OutputPorts:       true,
		StreamOutputPorts: false,
	}
}
