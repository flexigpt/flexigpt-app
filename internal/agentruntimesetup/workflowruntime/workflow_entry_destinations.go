package workflowruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func (a *Admission) workflowEntryDestinationsFromProgram(
	ctx context.Context,
	program workflowsessionRuntime.WorkflowProgram,
	overrides []workflowsessionRuntime.WorkflowDestinationOverride,
) ([]WorkflowEntryDestination, error) {
	return workflowEntryDestinationsFromProgramForAdmission(ctx, a, program, overrides)
}

func workflowEntryDestinationsFromProgramForAdmission(
	ctx context.Context,
	admission *Admission,
	program workflowsessionRuntime.WorkflowProgram,
	overrides []workflowsessionRuntime.WorkflowDestinationOverride,
) ([]WorkflowEntryDestination, error) {
	byCall, err := workflowCallDestinationOverrides(overrides)
	if err != nil {
		return nil, err
	}

	output := make([]WorkflowEntryDestination, 0)
	seen := make(map[string]struct{})
	err = workflowsessionRuntime.WalkWorkflowBlock(
		&program.Root,
		workflowsessionRuntime.WorkflowTreeVisitor{
			OnStep: func(node workflowsessionRuntime.WorkflowStepNode) error {
				call := node.Step.Call
				if call == nil || call.DeclarationPath == "" {
					return nil
				}
				if _, duplicate := seen[call.DeclarationPath]; duplicate {
					return nil
				}
				seen[call.DeclarationPath] = struct{}{}

				targetNames := workflowEntryCallTargetNames(program, *call)
				choices := make([]WorkflowDestinationTargetChoice, 0, len(targetNames))
				kinds := make([]WorkflowParticipantKind, 0, len(targetNames))
				for _, targetName := range targetNames {
					target, found := program.Targets[targetName]
					if !found {
						continue
					}
					kind := workflowParticipantKindForTarget(target.Kind)
					if !containsWorkflowParticipantKind(kinds, kind) {
						kinds = append(kinds, kind)
					}
					if choice, found := workflowEntryTargetChoice(
						targetName,
						target,
						"workflow",
					); found {
						choices = append(choices, choice)
					}
				}
				sort.Slice(choices, func(left, right int) bool {
					if choices[left].DisplayName != choices[right].DisplayName {
						return choices[left].DisplayName < choices[right].DisplayName
					}
					return choices[left].Selection.CanonicalKey() <
						choices[right].Selection.CanonicalKey()
				})

				capabilities := WorkflowEntryDestinationCapabilities{
					SetTarget: len(choices) != 0,
					Clear:     true,
				}
				for _, targetName := range targetNames {
					target, found := program.Targets[targetName]
					if !found {
						continue
					}
					if workflowTargetSupportsInvocationConfiguration(target.Kind) {
						capabilities.SetConfiguration = true
					}
					if workflowTargetSupportsDirectSettings(target.Kind) {
						capabilities.SetDirectSettings = true
					}
				}

				effective := WorkflowEntryDestinationValue{
					Source: WorkflowDestinationValueSourceWorkflow,
				}
				if len(choices) == 1 {
					value := choices[0]
					effective.Target = &value
				}

				if override, found := byCall[call.DeclarationPath]; found &&
					override.State ==
						workflowsessionRuntime.WorkflowDestinationOverrideSet {
					effective.Source = WorkflowDestinationValueSourcePreference
					if override.Target != nil {
						value := workflowEntryPreferenceTargetChoice(
							*override.Target,
							kinds,
						)
						if admission != nil {
							value.DisplayName = admission.workflowSelectionDisplayName(
								ctx,
								*override.Target,
								value.DisplayName,
							)
						}
						effective.Target = &value
						choices = appendWorkflowEntryTargetChoice(
							choices,
							value,
						)
					}
					if override.Configuration != nil {
						value := jsonutil.CloneJSONInValue(
							*override.Configuration,
						)
						effective.Configuration = &value
					}
					if override.Direct != nil {
						value := *override.Direct
						value.Arguments = value.Arguments.Clone()
						effective.Direct = &value
					}
				}

				displayName := workflowParticipantDisplayName(
					"",
					WorkflowParticipantKindStep,
				)
				if effective.Target != nil {
					displayName = effective.Target.DisplayName
				} else if len(choices) != 0 {
					displayName = choices[0].DisplayName
				}

				output = append(output, WorkflowEntryDestination{
					Destination: workflowsessionRuntime.WorkflowDestinationRef{
						Kind:     workflowsessionRuntime.WorkflowDestinationKindCall,
						CallPath: call.DeclarationPath,
					},
					DisplayName:   displayName,
					TargetKinds:   kinds,
					Effective:     effective,
					TargetChoices: choices,
					Capabilities:  capabilities,
				})
				return nil
			},
		},
	)
	if err != nil {
		return nil, err
	}

	sort.Slice(output, func(left, right int) bool {
		return output[left].Destination.CallPath <
			output[right].Destination.CallPath
	})
	return output, nil
}

func workflowEntryCallTargetNames(
	program workflowsessionRuntime.WorkflowProgram,
	call workflowsessionRuntime.WorkflowCall,
) []string {
	names := make(map[string]struct{})
	if call.Target.Kind == workflowsessionRuntime.WorkflowValueLiteral {
		if target, err := jsonutil.DecodeCanonicalValue[string](
			call.Target.Literal,
		); err == nil && target != "" {
			names[target] = struct{}{}
		}
	}
	for _, target := range call.AllowedTargets {
		if target != "" {
			names[target] = struct{}{}
		}
	}
	if call.AllowedTargetSet != "" {
		if set, found := program.TargetSets[call.AllowedTargetSet]; found {
			if set.Resolved == nil {
				for _, target := range set.Members {
					names[target] = struct{}{}
				}
			} else {
				for target := range program.Targets {
					names[target] = struct{}{}
				}
			}
		}
	}

	output := make([]string, 0, len(names))
	for target := range names {
		output = append(output, target)
	}
	sort.Strings(output)
	return output
}

func workflowEntryTargetChoice(
	targetName string,
	target workflowsessionRuntime.WorkflowTarget,
	source string,
) (WorkflowDestinationTargetChoice, bool) {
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
		return WorkflowDestinationTargetChoice{}, false
	}

	kind := workflowParticipantKindForTarget(target.Kind)
	return WorkflowDestinationTargetChoice{
		Selection:    *selection,
		DisplayName:  workflowUserFacingName(target.DisplayName, workflowParticipantDisplayName(targetName, kind)),
		TargetKind:   kind,
		Availability: WorkflowOptionAvailabilityAvailable,
		Source:       source,
	}, true
}

func workflowEntryPreferenceTargetChoice(
	selection basesession.ArtifactSelection,
	kinds []WorkflowParticipantKind,
) WorkflowDestinationTargetChoice {
	kind := WorkflowParticipantKindStep
	if len(kinds) == 1 {
		kind = kinds[0]
	}
	return WorkflowDestinationTargetChoice{
		Selection:    selection,
		DisplayName:  workflowParticipantDisplayName("", kind),
		TargetKind:   kind,
		Availability: WorkflowOptionAvailabilityAvailable,
		Source:       "preference",
	}
}

func appendWorkflowEntryTargetChoice(
	values []WorkflowDestinationTargetChoice,
	value WorkflowDestinationTargetChoice,
) []WorkflowDestinationTargetChoice {
	for _, current := range values {
		if current.Selection.CanonicalKey() == value.Selection.CanonicalKey() {
			return values
		}
	}
	return append(values, value)
}

func containsWorkflowParticipantKind(
	values []WorkflowParticipantKind,
	want WorkflowParticipantKind,
) bool {
	return slices.Contains(values, want)
}

// ListWorkflowDestinationOptions validates caller-supplied catalog candidates
// against the same target-family selection boundary used for destination
// replacement. It returns only source-compatible, currently available values.
func (a *Admission) ListWorkflowDestinationOptions(
	ctx context.Context,
	workflow basesession.ArtifactSelection,
	callPath string,
	candidates []basesession.ArtifactSelection,
) ([]WorkflowDestinationTargetChoice, error) {
	if a == nil || a.workflows == nil {
		return nil, errors.New("workflow destination discovery is unavailable")
	}
	if callPath == "" {
		return nil, errors.New("workflow call destination path is required")
	}

	plan, err := a.workflows.ResolvePlan(ctx, workflowArtifactRef(workflow))
	if err != nil {
		return nil, err
	}

	var call *workflowAPI.CallSite
	for index := range plan.Inventory.Calls {
		if plan.Inventory.Calls[index].Path == callPath {
			call = &plan.Inventory.Calls[index]
			break
		}
	}
	if call == nil {
		return nil, errors.New("workflow call destination is unavailable")
	}

	targetPlans := make(map[string]workflowAPI.TargetPlan)
	for _, value := range plan.Inventory.CallableTargets {
		targetPlans[value.Name] = value
	}

	sourceBindings := make([]workflowv1.CallableBinding, 0)
	for _, use := range call.TargetUses {
		targetPlan, found := targetPlans[use.Name]
		if !found {
			return nil, fmt.Errorf(
				"workflow call destination target %q is unavailable",
				use.Name,
			)
		}

		target := targetPlan.Target
		if target.Binding != "" {
			binding, found := plan.Document.Bindings[target.Binding]
			if !found {
				return nil, fmt.Errorf(
					"workflow binding %q is unavailable",
					target.Binding,
				)
			}
			sourceBindings = append(sourceBindings, binding)
			continue
		}

		targetCopy := target
		sourceBindings = append(sourceBindings, workflowv1.CallableBinding{
			Kind:    target.Kind,
			Default: &targetCopy,
		})
	}
	if len(sourceBindings) == 0 {
		return nil, errors.New(
			"workflow call destination has no compatible target family",
		)
	}

	seen := make(map[string]struct{}, len(candidates))
	output := make([]WorkflowDestinationTargetChoice, 0, len(candidates))
	for _, candidate := range candidates {
		if err := basesession.ValidateArtifactSelection(candidate); err != nil {
			return nil, err
		}
		if _, duplicate := seen[candidate.CanonicalKey()]; duplicate {
			continue
		}
		seen[candidate.CanonicalKey()] = struct{}{}

		for _, binding := range sourceBindings {
			pin, pinErr := a.pinBindingSelection(ctx, candidate, binding)
			if pinErr != nil {
				continue
			}

			kind := workflowParticipantKindForSourceBinding(binding)
			output = append(output, WorkflowDestinationTargetChoice{
				Selection: pin.Selection(),
				DisplayName: a.workflowSelectionDisplayName(
					ctx,
					pin.Selection(),
					workflowParticipantDisplayName("", kind),
				),
				TargetKind:   kind,
				Availability: WorkflowOptionAvailabilityAvailable,
				Source:       "candidate",
			})
			break
		}
	}

	sort.Slice(output, func(left, right int) bool {
		if output[left].DisplayName != output[right].DisplayName {
			return output[left].DisplayName < output[right].DisplayName
		}
		return output[left].Selection.CanonicalKey() <
			output[right].Selection.CanonicalKey()
	})
	return output, nil
}

func workflowParticipantKindForSourceBinding(
	binding workflowv1.CallableBinding,
) WorkflowParticipantKind {
	switch binding.Kind {
	case workflowv1.TargetAgent:
		return WorkflowParticipantKindAgent
	case workflowv1.TargetModel:
		return WorkflowParticipantKindModel
	case workflowv1.TargetWorkflow:
		return WorkflowParticipantKindWorkflow
	default:
		return WorkflowParticipantKindTool
	}
}
