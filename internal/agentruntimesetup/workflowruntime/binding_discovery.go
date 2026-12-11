package workflowruntime

import (
	"context"
	"errors"
	"fmt"
	"sort"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func (a *Admission) DescribeWorkflowBindings(
	ctx context.Context,
	selection basesession.ArtifactSelection,
	selected map[string]basesession.ArtifactSelection,
) ([]WorkflowBindingDescriptor, error) {
	if a == nil || a.workflows == nil {
		return nil, errors.New("workflow binding discovery is unavailable")
	}

	plan, err := a.workflows.ResolvePlan(
		ctx,
		workflowArtifactRef(selection),
	)
	if err != nil {
		return nil, err
	}
	closure, _, err := workflowAdmissionClosureFromPlan(plan)
	if err != nil {
		return nil, err
	}
	bindingPlans := workflowBindingPlanIndex(plan.Inventory.Bindings)

	names := make([]string, 0, len(plan.Document.Bindings))
	for name := range plan.Document.Bindings {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make([]WorkflowBindingDescriptor, 0, len(names))
	for _, name := range names {
		binding := plan.Document.Bindings[name]
		descriptor, describeErr := a.workflowBindingDescriptor(
			ctx,
			name,
			binding,
			bindingPlans[name],
			closure,
			selected[name],
		)
		if describeErr != nil {
			return nil, describeErr
		}
		output = append(output, descriptor)
	}
	return output, nil
}

func (a *Admission) ListWorkflowBindingOptions(
	ctx context.Context,
	selection basesession.ArtifactSelection,
	selected map[string]basesession.ArtifactSelection,
	bindingKey string,
	candidates []basesession.ArtifactSelection,
) ([]WorkflowBindingOption, error) {
	if bindingKey == "" {
		return nil, errors.New("workflow binding key is required")
	}

	descriptors, err := a.DescribeWorkflowBindings(
		ctx,
		selection,
		selected,
	)
	if err != nil {
		return nil, err
	}
	for _, descriptor := range descriptors {
		if descriptor.Key == bindingKey {
			return a.appendWorkflowBindingCandidates(
				ctx,
				selection,
				bindingKey,
				descriptor.Options,
				candidates,
			)
		}
	}
	return nil, errors.New("workflow binding is unavailable")
}

func (a *Admission) appendWorkflowBindingCandidates(
	ctx context.Context,
	workflow basesession.ArtifactSelection,
	bindingKey string,
	options []WorkflowBindingOption,
	candidates []basesession.ArtifactSelection,
) ([]WorkflowBindingOption, error) {
	if len(candidates) == 0 {
		return options, nil
	}

	plan, err := a.workflows.ResolvePlan(ctx, workflowArtifactRef(workflow))
	if err != nil {
		return nil, err
	}
	binding, found := plan.Document.Bindings[bindingKey]
	if !found {
		return nil, errors.New("workflow binding is unavailable")
	}

	seen := make(map[string]struct{}, len(options)+len(candidates))
	for _, option := range options {
		seen[option.Selection.CanonicalKey()] = struct{}{}
	}
	for _, candidate := range candidates {
		if err := basesession.ValidateArtifactSelection(candidate); err != nil {
			return nil, err
		}
		if _, duplicate := seen[candidate.CanonicalKey()]; duplicate {
			continue
		}
		seen[candidate.CanonicalKey()] = struct{}{}
		options = append(options, a.workflowSelectedBindingOption(
			ctx,
			binding,
			candidate,
		))
	}
	return options, nil
}

func (a *Admission) workflowBindingDescriptor(
	ctx context.Context,
	name string,
	binding workflowv1.CallableBinding,
	plan workflowAPI.BindingPlan,
	closure *workflowAdmissionClosure,
	selected basesession.ArtifactSelection,
) (WorkflowBindingDescriptor, error) {
	output := WorkflowBindingDescriptor{
		Key:              name,
		DisplayName:      workflowBindingDisplayName(binding),
		TargetFamily:     workflowBindingTargetFamily(binding),
		AllowReplacement: binding.AllowOverride,
		Options:          []WorkflowBindingOption{},
	}
	if binding.Default != nil && binding.Default.Server != nil {
		output.TargetFamily = WorkflowBindingTargetFamilyMCPTool
		output.MCPToolName = binding.Default.Ref
	}

	if plan.Default != nil {
		option, err := a.workflowDefaultBindingOption(
			ctx,
			binding,
			*plan.Default,
			closure,
		)
		if err != nil {
			return WorkflowBindingDescriptor{}, err
		}
		output.Default = &option
		output.Options = append(output.Options, option)
	}
	if selected.RootID != "" || selected.ArtifactID != "" {
		option := a.workflowSelectedBindingOption(ctx, binding, selected)
		output.Effective = &option
		if output.Default == nil ||
			output.Default.Selection.CanonicalKey() != option.Selection.CanonicalKey() {
			output.Options = append(output.Options, option)
		}
	} else if output.Default != nil {
		value := *output.Default
		value.Source = "default"
		output.Effective = &value
	}
	return output, nil
}

func (a *Admission) workflowDefaultBindingOption(
	ctx context.Context,
	binding workflowv1.CallableBinding,
	plan workflowAPI.TargetPlan,
	closure *workflowAdmissionClosure,
) (WorkflowBindingOption, error) {
	ref, found := workflowTargetArtifactRef(plan)
	if !found {
		return WorkflowBindingOption{}, fmt.Errorf(
			"workflow binding %q default is unavailable",
			plan.Name,
		)
	}
	facts, found := closure.artifact(ref)
	if !found {
		return WorkflowBindingOption{}, errors.New(
			"workflow binding default is absent from the workflow closure",
		)
	}
	selection := basesession.ArtifactSelection{
		RootID:           string(ref.RootID),
		ArtifactID:       string(ref.ArtifactID),
		ExpectedRevision: facts.revision,
		ExpectedDigest:   string(facts.definitionDigest),
	}
	option := WorkflowBindingOption{
		Selection:    selection,
		DisplayName:  workflowBindingOptionLabel(binding, "Default"),
		Availability: WorkflowOptionAvailabilityAvailable,
		Source:       "default",
	}
	if _, err := a.pinClosureArtifact(ctx, closure, ref); err != nil {
		option.Availability = WorkflowOptionAvailabilityUnavailable
		option.AvailabilityReason = err.Error()
	}
	return option, nil
}

func (a *Admission) workflowSelectedBindingOption(
	ctx context.Context,
	binding workflowv1.CallableBinding,
	selection basesession.ArtifactSelection,
) WorkflowBindingOption {
	output := WorkflowBindingOption{
		Selection:    selection,
		DisplayName:  workflowBindingOptionLabel(binding, "Selected"),
		Availability: WorkflowOptionAvailabilityAvailable,
		Source:       "explicit",
	}
	if _, err := a.pinBindingSelection(ctx, selection, binding); err != nil {
		output.Availability = WorkflowOptionAvailabilityUnavailable
		output.AvailabilityReason = err.Error()
	}
	return output
}

func workflowBindingTargetFamily(
	binding workflowv1.CallableBinding,
) WorkflowBindingTargetFamily {
	switch binding.Kind {
	case workflowv1.TargetAgent:
		return WorkflowBindingTargetFamilyAgent
	case workflowv1.TargetModel:
		return WorkflowBindingTargetFamilyModel
	case workflowv1.TargetWorkflow:
		return WorkflowBindingTargetFamilyWorkflow
	default:
		return WorkflowBindingTargetFamilyTool
	}
}

func workflowBindingDisplayName(
	binding workflowv1.CallableBinding,
) string {
	switch workflowBindingTargetFamily(binding) {
	case WorkflowBindingTargetFamilyAgent:
		return "Agent"
	case WorkflowBindingTargetFamilyModel:
		return "Model"
	case WorkflowBindingTargetFamilyWorkflow:
		return "Workflow"
	default:
		if binding.Default != nil && binding.Default.Server != nil {
			return "MCP Tool"
		}
		return "Tool"
	}
}

func workflowBindingOptionLabel(
	binding workflowv1.CallableBinding,
	prefix string,
) string {
	return prefix + " " + workflowBindingDisplayName(binding)
}
