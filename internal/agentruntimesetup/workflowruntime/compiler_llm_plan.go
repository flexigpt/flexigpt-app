package workflowruntime

import (
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowValueObject(
	values map[string]workflowv1.Value,
) (workflowsessionRuntime.WorkflowValue, error) {
	if len(values) == 0 {
		return workflowsessionRuntime.WorkflowValue{
			Kind:    workflowsessionRuntime.WorkflowValueLiteral,
			Literal: jsonutil.MustCanonicalValue(struct{}{}),
		}, nil
	}

	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)

	output := workflowsessionRuntime.WorkflowValue{
		Kind:   workflowsessionRuntime.WorkflowValueObject,
		Object: make([]workflowsessionRuntime.WorkflowValuePair, 0, len(keys)),
	}
	for _, key := range keys {
		value, err := compileWorkflowValue(values[key])
		if err != nil {
			return workflowsessionRuntime.WorkflowValue{}, err
		}
		output.Object = append(output.Object, workflowsessionRuntime.WorkflowValuePair{
			Key:   key,
			Value: value,
		})
	}
	return output, nil
}
