package workflowruntime

import (
	"errors"
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowStructuredOperation(
	document workflowv1.WorkflowDocument,
	input workflowv1.Step,
	output *workflowsessionRuntime.WorkflowStep,
) error {
	if output == nil {
		return errors.New("workflow structured step output is unavailable")
	}

	switch {
	case input.Scope != nil:
		block, err := compileWorkflowBlock(document, *input.Scope)
		if err != nil {
			return err
		}
		output.Scope = &block
		return nil

	case input.Choose != nil:
		value, err := compileWorkflowChoose(document, *input.Choose)
		if err != nil {
			return err
		}
		output.Choose = &value
		return nil

	case input.Parallel != nil:
		value, err := compileWorkflowParallel(document, *input.Parallel)
		if err != nil {
			return err
		}
		output.Parallel = &value
		return nil

	case input.Foreach != nil:
		value, err := compileWorkflowForeach(document, *input.Foreach)
		if err != nil {
			return err
		}
		output.Foreach = &value
		return nil

	case input.Repeat != nil:
		value, err := compileWorkflowRepeat(document, *input.Repeat)
		if err != nil {
			return err
		}
		output.Repeat = &value
		return nil

	case input.Machine != nil:
		value, err := compileWorkflowMachine(
			document,
			*input.Machine,
		)
		if err != nil {
			return err
		}
		output.Machine = &value
		return nil

	case input.Break != nil:
		output.Break = true
		return nil

	case input.Continue != nil:
		output.Continue = true
		return nil

	default:
		return errors.New("workflow structured operation is unavailable")
	}
}

func compileWorkflowChoose(
	document workflowv1.WorkflowDocument,
	input workflowv1.Choose,
) (workflowsessionRuntime.WorkflowChoose, error) {
	output := workflowsessionRuntime.WorkflowChoose{
		Cases: make([]workflowsessionRuntime.WorkflowCase, 0, len(input.Cases)),
	}
	for index := range input.Cases {
		when, err := compileWorkflowValue(input.Cases[index].When)
		if err != nil {
			return workflowsessionRuntime.WorkflowChoose{}, err
		}
		block, err := compileWorkflowBlock(document, input.Cases[index].Do)
		if err != nil {
			return workflowsessionRuntime.WorkflowChoose{}, err
		}
		output.Cases = append(output.Cases, workflowsessionRuntime.WorkflowCase{
			When: when,
			Do:   block,
		})
	}
	if input.Default != nil {
		block, err := compileWorkflowBlock(document, *input.Default)
		if err != nil {
			return workflowsessionRuntime.WorkflowChoose{}, err
		}
		output.Default = &block
	}
	return output, nil
}

func compileWorkflowCompletion(
	input *workflowv1.Completion,
) workflowsessionRuntime.WorkflowCompletion {
	if input == nil {
		return workflowsessionRuntime.WorkflowCompletion{Mode: workflowsessionRuntime.WorkflowCompletionModeAll}
	}

	output := workflowsessionRuntime.WorkflowCompletion{
		Mode: workflowsessionRuntime.WorkflowCompletionMode(input.Mode),
	}
	if input.Quorum != nil {
		output.Quorum = *input.Quorum
	}
	return output
}

func compileWorkflowParallel(
	document workflowv1.WorkflowDocument,
	input workflowv1.Parallel,
) (workflowsessionRuntime.WorkflowParallel, error) {
	names := make([]string, 0, len(input.Branches))
	for name := range input.Branches {
		names = append(names, name)
	}
	sort.Strings(names)
	merge, err := compileWorkflowParentStateMerge(input.Merge)
	if err != nil {
		return workflowsessionRuntime.WorkflowParallel{}, err
	}
	output := workflowsessionRuntime.WorkflowParallel{
		Completion: compileWorkflowCompletion(input.Completion),
		Errors:     workflowsessionRuntime.WorkflowCollectionErrorPolicy(input.Errors),
		Remaining:  workflowsessionRuntime.WorkflowRemainingPolicy(input.Remaining),
		Merge:      merge,
		Branches:   make([]workflowsessionRuntime.WorkflowBranch, 0, len(names)),
	}
	for _, name := range names {
		branch := input.Branches[name]
		value := workflowsessionRuntime.WorkflowBranch{
			Name: name,
		}
		if len(branch.When) != 0 {
			when, err := compileWorkflowValue(branch.When)
			if err != nil {
				return workflowsessionRuntime.WorkflowParallel{}, err
			}
			value.When = &when
		}
		block, err := compileWorkflowBlock(document, branch.Do)
		if err != nil {
			return workflowsessionRuntime.WorkflowParallel{}, err
		}
		value.Do = block
		output.Branches = append(output.Branches, value)
	}
	return output, nil
}

func compileWorkflowForeach(
	document workflowv1.WorkflowDocument,
	input workflowv1.Foreach,
) (workflowsessionRuntime.WorkflowForeach, error) {
	items, err := compileWorkflowValue(input.Items)
	if err != nil {
		return workflowsessionRuntime.WorkflowForeach{}, err
	}
	itemSchema, err := compileWorkflowSchema(document, input.ItemSchema)
	if err != nil {
		return workflowsessionRuntime.WorkflowForeach{}, err
	}
	block, err := compileWorkflowBlock(document, input.Do)
	if err != nil {
		return workflowsessionRuntime.WorkflowForeach{}, err
	}

	merge, err := compileWorkflowParentStateMerge(input.Merge)
	if err != nil {
		return workflowsessionRuntime.WorkflowForeach{}, err
	}
	output := workflowsessionRuntime.WorkflowForeach{
		Items:      items,
		ItemSchema: itemSchema,
		Completion: compileWorkflowCompletion(input.Completion),
		Errors:     workflowsessionRuntime.WorkflowCollectionErrorPolicy(input.Errors),
		Remaining:  workflowsessionRuntime.WorkflowRemainingPolicy(input.Remaining),
		Merge:      merge,
		Do:         block,
	}
	if input.Concurrency != nil {
		output.Concurrency = *input.Concurrency
	}
	if input.MaxItems != nil {
		value := *input.MaxItems
		output.MaxItems = &value
	}
	return output, nil
}

func compileWorkflowRepeatState(
	document workflowv1.WorkflowDocument,
	input *workflowv1.State,
) (*workflowsessionRuntime.WorkflowStateSpec, error) {
	if input == nil {
		return nil, nil
	}

	schema, err := compileWorkflowSchema(document, input.Schema)
	if err != nil {
		return nil, err
	}
	initial, err := compileWorkflowValue(input.Initial)
	if err != nil {
		return nil, err
	}
	return &workflowsessionRuntime.WorkflowStateSpec{
		Schema:  schema,
		Initial: initial,
	}, nil
}

func compileWorkflowRepeat(
	document workflowv1.WorkflowDocument,
	input workflowv1.Repeat,
) (workflowsessionRuntime.WorkflowRepeat, error) {
	block, err := compileWorkflowBlock(document, input.Do)
	if err != nil {
		return workflowsessionRuntime.WorkflowRepeat{}, err
	}
	state, err := compileWorkflowRepeatState(document, input.State)
	if err != nil {
		return workflowsessionRuntime.WorkflowRepeat{}, err
	}

	output := workflowsessionRuntime.WorkflowRepeat{
		Lifetime:    workflowsessionRuntime.WorkflowRepeatLifetime(input.Lifetime),
		State:       state,
		OnExhausted: workflowsessionRuntime.WorkflowRepeatExhaustedPolicy(input.OnExhausted),
		Do:          block,
	}
	if input.MaxIterations != nil {
		value := *input.MaxIterations
		output.MaxIterations = &value
	}
	if len(input.Count) != 0 {
		value, err := compileWorkflowValue(input.Count)
		if err != nil {
			return workflowsessionRuntime.WorkflowRepeat{}, err
		}
		output.Count = &value
	}
	if len(input.While) != 0 {
		value, err := compileWorkflowValue(input.While)
		if err != nil {
			return workflowsessionRuntime.WorkflowRepeat{}, err
		}
		output.While = &value
	}
	if len(input.Until) != 0 {
		value, err := compileWorkflowValue(input.Until)
		if err != nil {
			return workflowsessionRuntime.WorkflowRepeat{}, err
		}
		output.Until = &value
	}
	if input.Timeout != "" {
		timeout, err := workflowsessionRuntime.ParseWorkflowDuration(
			input.Timeout,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowRepeat{}, err
		}
		output.Timeout = timeout
	}
	return output, nil
}
