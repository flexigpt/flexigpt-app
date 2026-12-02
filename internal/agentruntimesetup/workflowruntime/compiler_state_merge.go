package workflowruntime

import (
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowParentStateMerge(
	input *workflowv1.StateMerge,
) (*workflowsessionRuntime.WorkflowParentStateMerge, error) {
	if input == nil {
		return nil, nil
	}

	keys := make([]string, 0, len(input.Values))
	for key := range input.Values {
		keys = append(keys, key)
	}
	sort.Strings(keys)

	output := &workflowsessionRuntime.WorkflowParentStateMerge{
		Values: make(
			[]workflowsessionRuntime.WorkflowValuePair,
			0,
			len(keys),
		),
		Remove: append([]string(nil), input.Remove...),
	}
	for _, key := range keys {
		value, err := compileWorkflowValue(input.Values[key])
		if err != nil {
			return nil, err
		}
		output.Values = append(output.Values, workflowsessionRuntime.WorkflowValuePair{
			Key:   key,
			Value: value,
		})
	}
	return output, nil
}
