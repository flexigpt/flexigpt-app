package workflowruntime

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func workflowCallDestinationOverrides(
	values []workflowsessionRuntime.WorkflowDestinationOverride,
) (map[string]workflowsessionRuntime.WorkflowDestinationOverride, error) {
	if len(values) == 0 {
		return nil, nil
	}

	output := make(
		map[string]workflowsessionRuntime.WorkflowDestinationOverride,
		len(values),
	)
	for _, value := range values {
		if err := value.Validate(); err != nil {
			return nil, err
		}
		if value.Destination.Kind != workflowsessionRuntime.WorkflowDestinationKindCall {
			continue
		}
		if _, duplicate := output[value.Destination.CallPath]; duplicate {
			return nil, errors.New(
				"workflow call destination override is duplicated",
			)
		}
		output[value.Destination.CallPath] = value
	}
	return output, nil
}

func applyWorkflowBindingDestinationOverrides(
	bindings map[string]basesession.ArtifactSelection,
	values []workflowsessionRuntime.WorkflowDestinationOverride,
) (map[string]basesession.ArtifactSelection, error) {
	var output map[string]basesession.ArtifactSelection
	ensureOutput := func() map[string]basesession.ArtifactSelection {
		if output != nil {
			return output
		}
		output = make(
			map[string]basesession.ArtifactSelection,
			len(bindings)+len(values),
		)
		maps.Copy(output, bindings)
		return output
	}

	for _, value := range values {
		if err := value.Validate(); err != nil {
			return nil, err
		}
		if value.Destination.Kind != workflowsessionRuntime.WorkflowDestinationKindBinding {
			continue
		}

		current := ensureOutput()
		switch value.State {
		case workflowsessionRuntime.WorkflowDestinationOverrideSet:
			if value.Target == nil {
				return nil, errors.New(
					"workflow binding destination has no selected target",
				)
			}
			current[value.Destination.BindingKey] = *value.Target
		case workflowsessionRuntime.WorkflowDestinationOverrideClear:
			delete(current, value.Destination.BindingKey)
		default:
			return nil, errors.New("workflow binding destination state is invalid")
		}
	}
	if output == nil {
		return bindings, nil
	}
	return output, nil
}

func (a *Admission) applyDestinationOverrides(
	ctx context.Context,
	plan workflowAdmissionPlan,
	document workflowv1.WorkflowDocument,
	program *workflowsessionRuntime.WorkflowProgram,
	closure *workflowAdmissionClosure,
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
	overrides map[string]workflowsessionRuntime.WorkflowDestinationOverride,
	transports map[string]WorkflowInvocationTargetCapabilities,
) error {
	if len(overrides) == 0 {
		return nil
	}
	if program == nil {
		return errors.New("workflow program is unavailable")
	}

	targetPlans := make(map[string]workflowAPI.TargetPlan)
	for _, target := range plan.facts.Inventory.CallableTargets {
		targetPlans[target.Name] = target
	}

	for path, override := range overrides {
		call := workflowCallAtDeclarationPath(&program.Root, path)
		if call == nil {
			return fmt.Errorf(
				"workflow destination %q is unavailable",
				path,
			)
		}
		if override.State == workflowsessionRuntime.WorkflowDestinationOverrideClear {
			continue
		}
		if override.Direct != nil {
			value := *override.Direct
			call.DirectSettings = &value
		}
		if override.Target == nil {
			continue
		}

		targetName, err := workflowLiteralCallTarget(*call)
		if err != nil {
			return fmt.Errorf(
				"workflow destination %q target override: %w",
				path,
				err,
			)
		}
		targetPlan, found := targetPlans[targetName]
		if !found {
			return fmt.Errorf(
				"workflow destination %q target is unavailable",
				path,
			)
		}
		if targetPlan.Target.Binding != "" {
			return fmt.Errorf(
				"workflow destination %q uses binding %q; select that binding instead",
				path,
				targetPlan.Target.Binding,
			)
		}

		target, transport, err := a.bindDestinationTarget(
			ctx,
			document,
			targetPlan,
			*override.Target,
			closure,
			defaults,
			ownerModel,
		)
		if err != nil {
			return fmt.Errorf(
				"workflow destination %q target override: %w",
				path,
				err,
			)
		}

		overrideName := workflowDestinationTargetName(path)
		if _, exists := program.Targets[overrideName]; exists {
			return errors.New("workflow destination target identity conflicts")
		}
		program.Targets[overrideName] = target
		transports[overrideName] = transport
		call.Target = workflowsessionRuntime.WorkflowValue{
			Kind:    workflowsessionRuntime.WorkflowValueLiteral,
			Literal: jsonutil.MustCanonicalValue(overrideName),
		}
	}
	return nil
}

func workflowLiteralCallTarget(
	call workflowsessionRuntime.WorkflowCall,
) (string, error) {
	if call.Target.Kind != workflowsessionRuntime.WorkflowValueLiteral {
		return "", errors.New(
			"target replacement requires a statically selected call target",
		)
	}
	value, err := jsonutil.DecodeCanonicalValue[string](call.Target.Literal)
	if err != nil || value == "" {
		return "", errors.New("call target is not a target name")
	}
	return value, nil
}

func workflowDestinationTargetName(path string) string {
	sum := sha256.Sum256([]byte(path))
	return "destination-target-" + hex.EncodeToString(sum[:8])
}

func (a *Admission) bindDestinationTarget(
	ctx context.Context,
	document workflowv1.WorkflowDocument,
	targetPlan workflowAPI.TargetPlan,
	selection basesession.ArtifactSelection,
	closure *workflowAdmissionClosure,
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
) (
	workflowsessionRuntime.WorkflowTarget,
	WorkflowInvocationTargetCapabilities,
	error,
) {
	source := targetPlan.Target
	if source.Binding != "" {
		return workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{},
			errors.New("binding target cannot be replaced as a fixed destination")
	}

	pin, err := a.pinBindingSelection(
		ctx,
		selection,
		workflowv1.CallableBinding{
			Kind:    source.Kind,
			Default: &source,
		},
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{},
			err
	}

	var target workflowsessionRuntime.WorkflowTarget
	switch source.Kind {
	case workflowv1.TargetAgent:
		target, err = finalizeWorkflowTarget(
			document,
			source,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetAgent,
				Artifact: &pin,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
			},
		)

	case workflowv1.TargetModel:
		target, err = finalizeWorkflowTarget(
			document,
			source,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetModel,
				Artifact: &pin,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
			},
		)

	case workflowv1.TargetTool:
		if source.Server != nil {
			if a.mcpTools == nil {
				return workflowsessionRuntime.WorkflowTarget{},
					WorkflowInvocationTargetCapabilities{},
					ErrBindingUnavailable
			}
			tool, prepareErr := a.mcpTools.PrepareDirectMCPTool(
				ctx,
				pin,
				source.Ref,
			)
			if prepareErr != nil {
				return workflowsessionRuntime.WorkflowTarget{},
					WorkflowInvocationTargetCapabilities{},
					prepareErr
			}
			target, err = finalizeWorkflowTarget(
				document,
				source,
				workflowsessionRuntime.WorkflowTarget{
					Kind:     workflowsessionRuntime.WorkflowTargetMCPTool,
					Artifact: &pin,
					Tool:     &tool,
					Effect: workflowsessionRuntime.EffectContract{
						Kind: workflowsessionRuntime.EffectKindNonIdempotent,
					},
				},
			)
			break
		}

		if a.tools == nil {
			return workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{},
				ErrBindingUnavailable
		}
		providerManaged, inspectErr := a.tools.IsProviderManagedTool(ctx, pin)
		if inspectErr != nil {
			return workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{},
				inspectErr
		}
		if providerManaged {
			if ownerModel == nil {
				return workflowsessionRuntime.WorkflowTarget{},
					WorkflowInvocationTargetCapabilities{},
					ErrBindingUnavailable
			}
			if *ownerModel == nil {
				*ownerModel, err = a.workflowOwnerModel(ctx, defaults)
				if err != nil {
					return workflowsessionRuntime.WorkflowTarget{},
						WorkflowInvocationTargetCapabilities{},
						err
				}
			}
			if *ownerModel == nil {
				return workflowsessionRuntime.WorkflowTarget{},
					WorkflowInvocationTargetCapabilities{},
					ErrBindingUnavailable
			}
			target, err = finalizeWorkflowTarget(
				document,
				source,
				workflowsessionRuntime.WorkflowTarget{
					Kind: workflowsessionRuntime.WorkflowTargetProviderTool,
					ProviderTool: &workflowsessionRuntime.ProviderManagedToolTarget{
						OwnerModel: **ownerModel,
						Artifact:   pin,
					},
					Effect: workflowsessionRuntime.EffectContract{
						Kind: workflowsessionRuntime.EffectKindRead,
					},
				},
			)
			break
		}

		tool, prepareErr := a.tools.PrepareDirectTool(ctx, pin)
		if prepareErr != nil {
			return workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{},
				prepareErr
		}
		target, err = finalizeWorkflowTarget(
			document,
			source,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetTool,
				Artifact: &pin,
				Tool:     &tool,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindNonIdempotent,
				},
			},
		)

	case workflowv1.TargetWorkflow:
		nested, nestedErr := a.bindInvocationWorkflow(
			ctx,
			selection,
			nil,
			true,
			closure,
			defaults,
			ownerModel,
		)
		if nestedErr != nil {
			return workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{},
				nestedErr
		}
		target, err = finalizeWorkflowTarget(
			document,
			source,
			workflowsessionRuntime.WorkflowTarget{
				Kind:          workflowsessionRuntime.WorkflowTargetWorkflow,
				NestedProgram: &nested.Program,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
			},
		)

	default:
		err = errors.New("workflow destination target family is unsupported")
	}
	if err != nil {
		return workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{},
			err
	}
	return a.prepareBoundTarget(ctx, targetPlan, target)
}
