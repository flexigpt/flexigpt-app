package workflowruntime

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"sort"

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
		if value.State == workflowsessionRuntime.WorkflowDestinationOverrideSet &&
			(value.Target == nil ||
				value.Configuration != nil ||
				value.Direct != nil) {
			return nil, errors.New(
				"workflow binding destinations accept only a target selection",
			)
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

// applyDestinationOverrides resolves one explicit target replacement before
// graph admission. A static call becomes a literal selected target. A dynamic
// target set retains its resolver boundary, but the resolver receives one
// persisted source member and maps it to the prepared replacement target.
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
	bindingPlans := workflowBindingPlanIndex(plan.facts.Inventory.Bindings)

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
		if override.Target != nil {
			sourceTarget,
				target,
				transport,
				err := a.bindDestinationOverrideTarget(
				ctx,
				document,
				plan,
				*program,
				*call,
				targetPlans,
				bindingPlans,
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
				return errors.New(
					"workflow destination target identity conflicts",
				)
			}
			program.Targets[overrideName] = target
			transports[overrideName] = transport
			call.Target = workflowsessionRuntime.WorkflowValue{
				Kind:    workflowsessionRuntime.WorkflowValueLiteral,
				Literal: jsonutil.MustCanonicalValue(overrideName),
			}

			if call.AllowedTargetSet != "" {
				if err := replaceDestinationTargetSet(
					program,
					call,
					sourceTarget,
					overrideName,
					path,
				); err != nil {
					return err
				}
			}
		}
		if err := validateWorkflowCallOverrideScope(
			*program,
			*call,
			override,
		); err != nil {
			return fmt.Errorf(
				"workflow destination %q settings: %w",
				path,
				err,
			)
		}
		if override.Direct != nil {
			value := *override.Direct
			call.DirectSettings = &value
		}
	}
	return nil
}

func validateWorkflowCallOverrideScope(
	program workflowsessionRuntime.WorkflowProgram,
	call workflowsessionRuntime.WorkflowCall,
	override workflowsessionRuntime.WorkflowDestinationOverride,
) error {
	if override.Configuration == nil && override.Direct == nil {
		return nil
	}

	names, err := workflowCallOverrideTargetNames(call)
	if err != nil {
		return err
	}
	for _, name := range names {
		target, found := program.Targets[name]
		if !found {
			return errors.New("workflow destination target is unavailable")
		}
		if override.Direct != nil &&
			!workflowTargetSupportsDirectSettings(target.Kind) {
			return errors.New(
				"direct operation settings require a direct Tool destination",
			)
		}
		if override.Configuration != nil &&
			!workflowTargetSupportsInvocationConfiguration(target.Kind) {
			return errors.New(
				"invocation configuration requires a Model, Agent, or provider-managed Tool destination",
			)
		}
	}
	return nil
}

func workflowCallOverrideTargetNames(
	call workflowsessionRuntime.WorkflowCall,
) ([]string, error) {
	if call.Target.Kind == workflowsessionRuntime.WorkflowValueLiteral {
		name, err := jsonutil.DecodeCanonicalValue[string](call.Target.Literal)
		if err != nil || name == "" {
			return nil, errors.New(
				"workflow destination has no selected target",
			)
		}
		return []string{name}, nil
	}
	if len(call.AllowedTargets) != 0 {
		return append([]string(nil), call.AllowedTargets...), nil
	}
	if call.AllowedTargetSet != "" {
		return nil, errors.New(
			"destination settings for a resolver-backed target set require an explicit target selection",
		)
	}
	return nil, errors.New("workflow destination target is dynamic")
}

func workflowTargetSupportsDirectSettings(
	kind workflowsessionRuntime.WorkflowTargetKind,
) bool {
	switch kind {
	case workflowsessionRuntime.WorkflowTargetTool,
		workflowsessionRuntime.WorkflowTargetMCPTool:
		return true
	default:
		return false
	}
}

func workflowTargetSupportsInvocationConfiguration(
	kind workflowsessionRuntime.WorkflowTargetKind,
) bool {
	switch kind {
	case workflowsessionRuntime.WorkflowTargetModel,
		workflowsessionRuntime.WorkflowTargetAgent,
		workflowsessionRuntime.WorkflowTargetProviderTool:
		return true
	default:
		return false
	}
}

func (a *Admission) bindDestinationOverrideTarget(
	ctx context.Context,
	document workflowv1.WorkflowDocument,
	plan workflowAdmissionPlan,
	program workflowsessionRuntime.WorkflowProgram,
	call workflowsessionRuntime.WorkflowCall,
	targetPlans map[string]workflowAPI.TargetPlan,
	bindingPlans map[string]workflowAPI.BindingPlan,
	selection basesession.ArtifactSelection,
	closure *workflowAdmissionClosure,
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
) (
	string,
	workflowsessionRuntime.WorkflowTarget,
	WorkflowInvocationTargetCapabilities,
	error,
) {
	if targetName, err := workflowLiteralCallTarget(call); err == nil {
		targetPlan, found := targetPlans[targetName]
		if !found {
			return "", workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{},
				errors.New("workflow destination target is unavailable")
		}
		target, transport, bindErr := a.bindDestinationCandidate(
			ctx,
			document,
			targetPlan,
			selection,
			closure,
			defaults,
			ownerModel,
			bindingPlans,
		)
		return targetName, target, transport, bindErr
	}

	if call.AllowedTargetSet == "" {
		return "", workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{},
			errors.New(
				"dynamic target replacement requires an allowed target set",
			)
	}
	set, found := program.TargetSets[call.AllowedTargetSet]
	if !found {
		return "", workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{},
			errors.New("workflow target set is unavailable")
	}

	candidates := make([]string, 0)
	if set.Resolved == nil {
		candidates = append(candidates, set.Members...)
	} else {
		for name := range targetPlans {
			candidates = append(candidates, name)
		}
	}
	sort.Strings(candidates)

	var (
		selectedName string
		selected     workflowsessionRuntime.WorkflowTarget
		transport    WorkflowInvocationTargetCapabilities
	)
	for _, name := range candidates {
		targetPlan, found := targetPlans[name]
		if !found {
			continue
		}
		target, candidateTransport, bindErr := a.bindDestinationCandidate(
			ctx,
			document,
			targetPlan,
			selection,
			closure,
			defaults,
			ownerModel,
			bindingPlans,
		)
		if bindErr != nil {
			continue
		}
		if selectedName != "" &&
			target.Kind != selected.Kind {
			return "", workflowsessionRuntime.WorkflowTarget{},
				WorkflowInvocationTargetCapabilities{},
				errors.New(
					"selected target matches incompatible target-set families",
				)
		}
		if selectedName == "" {
			selectedName = name
			selected = target
			transport = candidateTransport
		}
	}
	if selectedName == "" {
		return "", workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{},
			errors.New(
				"selected target is not compatible with this target set",
			)
	}
	return selectedName, selected, transport, nil
}

func (a *Admission) bindDestinationCandidate(
	ctx context.Context,
	document workflowv1.WorkflowDocument,
	targetPlan workflowAPI.TargetPlan,
	selection basesession.ArtifactSelection,
	closure *workflowAdmissionClosure,
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
	bindingPlans map[string]workflowAPI.BindingPlan,
) (
	workflowsessionRuntime.WorkflowTarget,
	WorkflowInvocationTargetCapabilities,
	error,
) {
	if targetPlan.Target.Binding == "" {
		return a.bindDestinationTarget(
			ctx,
			document,
			targetPlan,
			selection,
			closure,
			defaults,
			ownerModel,
		)
	}

	bindingName := targetPlan.Target.Binding
	bound, err := a.bindInvocationBinding(
		ctx,
		document,
		targetPlan,
		closure,
		defaults,
		ownerModel,
		map[string]basesession.ArtifactSelection{
			bindingName: selection,
		},
		bindingPlans,
		true,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowTarget{},
			WorkflowInvocationTargetCapabilities{},
			err
	}
	return a.prepareBoundTarget(ctx, targetPlan, bound)
}

func replaceDestinationTargetSet(
	program *workflowsessionRuntime.WorkflowProgram,
	call *workflowsessionRuntime.WorkflowCall,
	sourceTarget string,
	overrideTarget string,
	path string,
) error {
	if program == nil || call == nil {
		return errors.New("workflow destination target set owner is unavailable")
	}
	original, found := program.TargetSets[call.AllowedTargetSet]
	if !found {
		return errors.New("workflow target set is unavailable")
	}

	replacement := jsonutil.CloneJSONInValue(original)
	if replacement.Resolved == nil {
		replacement.Members = []string{overrideTarget}
	} else {
		replacement.Members = nil
		replacement.Resolved.Value = workflowsessionRuntime.WorkflowValue{
			Kind:    workflowsessionRuntime.WorkflowValueLiteral,
			Literal: jsonutil.MustCanonicalValue([]string{sourceTarget}),
		}
		replacement.OverrideMembers = map[string]string{
			sourceTarget: overrideTarget,
		}
	}

	name := workflowDestinationTargetSetName(path)
	program.TargetSets[name] = replacement
	call.AllowedTargetSet = name
	call.AllowedTargets = []string{overrideTarget}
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

func workflowDestinationTargetSetName(path string) string {
	sum := sha256.Sum256([]byte("set\x00" + path))
	return "destination-target-set-" + hex.EncodeToString(sum[:8])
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
			true,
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
