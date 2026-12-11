package workflowruntime

import (
	"context"
	"errors"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	"github.com/flexigpt/flexigpt-app/internal/cryptoutil"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/declaration"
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
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
	bindings map[string]basesession.ArtifactSelection,
	plans map[string]workflowAPI.BindingPlan,
	prepareInvocationTemplates bool,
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

	pin, selection, defaultPlan, overridden, err := a.bindingSelection(
		ctx,
		source.Binding,
		binding,
		closure,
		bindings,
		plans,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowTarget{}, err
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

	case workflowv1.TargetTool:
		if binding.Default != nil && binding.Default.Server != nil {
			if a.mcpTools == nil {
				return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
					"%w: MCP Tool binding %q has no MCP preparation service",
					ErrBindingUnavailable,
					source.Binding,
				)
			}
			tool, prepareErr := a.mcpTools.PrepareDirectMCPTool(
				ctx,
				pin,
				binding.Default.Ref,
			)
			if prepareErr != nil {
				return workflowsessionRuntime.WorkflowTarget{}, prepareErr
			}
			return finalizeWorkflowTarget(
				document,
				effective,
				workflowsessionRuntime.WorkflowTarget{
					Kind:     workflowsessionRuntime.WorkflowTargetMCPTool,
					Artifact: &pin,
					Tool:     &tool,
					Effect: workflowsessionRuntime.EffectContract{
						Kind: workflowsessionRuntime.EffectKindNonIdempotent,
					},
					DeclarationPath: targetPlan.Path,
				},
			)
		}

		if a.tools == nil {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: direct Tool binding %q has no Tool preparation service",
				ErrBindingUnavailable,
				source.Binding,
			)
		}
		providerManaged, inspectErr := a.tools.IsProviderManagedTool(ctx, pin)
		if inspectErr != nil {
			return workflowsessionRuntime.WorkflowTarget{}, inspectErr
		}
		if providerManaged {
			if ownerModel == nil {
				return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
					"%w: provider-managed Tool binding %q has no Model owner",
					ErrBindingUnavailable,
					source.Binding,
				)
			}
			if *ownerModel == nil {
				value, ownerErr := a.workflowOwnerModel(ctx, defaults)
				if ownerErr != nil {
					return workflowsessionRuntime.WorkflowTarget{}, ownerErr
				}
				*ownerModel = value
			}
			if *ownerModel == nil {
				return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
					"%w: provider-managed Tool binding %q requires a Model owner",
					ErrBindingUnavailable,
					source.Binding,
				)
			}
			return finalizeWorkflowTarget(
				document,
				effective,
				workflowsessionRuntime.WorkflowTarget{
					Kind: workflowsessionRuntime.WorkflowTargetProviderTool,
					ProviderTool: &workflowsessionRuntime.ProviderManagedToolTarget{
						OwnerModel: **ownerModel,
						Artifact:   pin,
					},
					Effect: workflowsessionRuntime.EffectContract{
						Kind: workflowsessionRuntime.EffectKindRead,
					},
					DeclarationPath: targetPlan.Path,
				},
			)
		}

		tool, prepareErr := a.tools.PrepareDirectTool(ctx, pin)
		if prepareErr != nil {
			return workflowsessionRuntime.WorkflowTarget{}, prepareErr
		}
		return finalizeWorkflowTarget(
			document,
			effective,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetTool,
				Artifact: &pin,
				Tool:     &tool,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindNonIdempotent,
				},
				DeclarationPath: targetPlan.Path,
			},
		)

	case workflowv1.TargetWorkflow:
		nested, nestedErr := a.bindInvocationWorkflow(
			ctx,
			selection,
			defaultPlan,
			overridden,
			closure,
			defaults,
			ownerModel,
			prepareInvocationTemplates,
		)
		if nestedErr != nil {
			return workflowsessionRuntime.WorkflowTarget{}, nestedErr
		}
		return finalizeWorkflowTarget(
			document,
			effective,
			workflowsessionRuntime.WorkflowTarget{
				Kind:          workflowsessionRuntime.WorkflowTargetWorkflow,
				NestedProgram: &nested.Program,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
				DeclarationPath: targetPlan.Path,
			},
		)

	default:
		return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
			"%w: binding %q has an unsupported target kind %q",
			ErrBindingUnavailable,
			source.Binding,
			effective.Kind,
		)
	}
}

func (a *Admission) bindingSelection(
	ctx context.Context,
	name string,
	binding workflowv1.CallableBinding,
	closure *workflowAdmissionClosure,
	selections map[string]basesession.ArtifactSelection,
	plans map[string]workflowAPI.BindingPlan,
) (
	basesession.ArtifactPin,
	basesession.ArtifactSelection,
	*workflowAPI.TargetPlan,
	bool,
	error,
) {
	plan, found := plans[name]
	if !found {
		return basesession.ArtifactPin{},
			basesession.ArtifactSelection{},
			nil,
			false,
			fmt.Errorf("workflow binding %q has no planning facts", name)
	}
	if selected, overridden := selections[name]; overridden {
		pin, err := a.pinBindingSelection(
			ctx,
			selected,
			binding,
		)
		if err != nil {
			return basesession.ArtifactPin{},
				basesession.ArtifactSelection{},
				nil,
				false,
				err
		}
		return pin, selected, plan.Default, true, nil
	}
	if plan.Default == nil {
		return basesession.ArtifactPin{},
			basesession.ArtifactSelection{},
			nil,
			false,
			fmt.Errorf(
				"%w: workflow binding %q requires a caller selection",
				ErrBindingUnavailable,
				name,
			)
	}
	ref, found := workflowTargetArtifactRef(*plan.Default)
	if !found {
		return basesession.ArtifactPin{},
			basesession.ArtifactSelection{},
			nil,
			false,
			fmt.Errorf(
				"%w: workflow binding %q default has no source-backed Artifact",
				ErrBindingUnavailable,
				name,
			)
	}
	pin, err := a.pinClosureArtifact(ctx, closure, ref)
	if err != nil {
		return basesession.ArtifactPin{},
			basesession.ArtifactSelection{},
			nil,
			false,
			err
	}
	return pin,
		workflowSelectionForAdmissionPlan(workflowAdmissionPlan{
			artifact:         ref,
			revision:         pin.Revision,
			definitionDigest: cryptoutil.Digest(pin.Digest),
		}),
		plan.Default,
		false,
		nil
}

func (a *Admission) pinBindingSelection(
	ctx context.Context,
	selection basesession.ArtifactSelection,
	binding workflowv1.CallableBinding,
) (basesession.ArtifactPin, error) {
	ref := contributionruntime.ArtifactRefForSelection(selection)
	artifactValue, err := contributionruntime.ReadArtifact(
		ctx,
		a.artifacts,
		ref,
	)
	if err != nil {
		return basesession.ArtifactPin{}, err
	}

	expectedKind, err := bindingArtifactKind(binding)
	if err != nil {
		return basesession.ArtifactPin{}, err
	}
	if artifactValue.Kind != expectedKind {
		return basesession.ArtifactPin{}, fmt.Errorf(
			"workflow binding %q requires artifact kind %q, got %q",
			binding.Kind,
			expectedKind,
			artifactValue.Kind,
		)
	}

	pin, err := contributionruntime.PinAvailableArtifact(artifactValue)
	if err != nil {
		return basesession.ArtifactPin{}, err
	}
	if err := basesession.CheckArtifactSelectionPin(selection, pin); err != nil {
		return basesession.ArtifactPin{}, err
	}
	return pin, nil
}

func bindingArtifactKind(
	binding workflowv1.CallableBinding,
) (artifactModel.ArtifactKind, error) {
	if binding.Kind == workflowv1.TargetTool &&
		binding.Default != nil &&
		binding.Default.Server != nil {
		return artifactModel.ArtifactKind(declaration.TypeMCP), nil
	}
	switch binding.Kind {
	case workflowv1.TargetAgent, workflowv1.TargetTool,
		workflowv1.TargetModel, workflowv1.TargetWorkflow:
		return artifactModel.ArtifactKind(binding.Kind), nil
	default:
		return "", fmt.Errorf(
			"workflow binding has unsupported target kind %q",
			binding.Kind,
		)
	}
}

func (a *Admission) bindInvocationWorkflow(
	ctx context.Context,
	selection basesession.ArtifactSelection,
	defaultPlan *workflowAPI.TargetPlan,
	overridden bool,
	closure *workflowAdmissionClosure,
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
	prepareInvocationTemplates bool,
) (workflowsessionRuntime.WorkflowAdmissionResult, error) {
	var inheritedOwnerModel *basesession.ArtifactPin
	if ownerModel != nil {
		inheritedOwnerModel = *ownerModel
	}

	if !overridden && defaultPlan != nil {
		ref, found := workflowTargetArtifactRef(*defaultPlan)
		if !found {
			return workflowsessionRuntime.WorkflowAdmissionResult{}, fmt.Errorf(
				"%w: workflow binding default has no source-backed Workflow",
				ErrBindingUnavailable,
			)
		}
		planned, found := closure.workflow(ref)
		if !found {
			return workflowsessionRuntime.WorkflowAdmissionResult{}, fmt.Errorf(
				"%w: Workflow binding default is absent from the static closure",
				ErrBindingUnavailable,
			)
		}
		return a.admitPlanned(
			ctx,
			planned,
			workflowSelectionForAdmissionPlan(planned),
			nil,
			closure,
			false,
			defaults,
			nil,
			nil,
			inheritedOwnerModel,
			nil,
			nil,
			prepareInvocationTemplates,
		)
	}

	ref := contributionruntime.ArtifactRefForSelection(selection)
	plan, err := a.workflows.ResolvePlan(ctx, ref)
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}
	if !plan.CompositionComplete {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, fmt.Errorf(
			"%w: unresolved required workflow capability",
			ErrBindingUnavailable,
		)
	}
	selectedClosure, root, err := workflowAdmissionClosureFromPlan(plan)
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}
	return a.admitPlanned(
		ctx,
		root,
		selection,
		nil,
		selectedClosure,
		false,
		defaults,
		nil,
		nil,
		inheritedOwnerModel,
		nil,
		nil,
		prepareInvocationTemplates,
	)
}
