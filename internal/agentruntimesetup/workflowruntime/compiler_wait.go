package workflowruntime

import (
	"errors"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowWait(
	document workflowv1.WorkflowDocument,
	input workflowv1.Wait,
) (workflowsessionRuntime.WorkflowWait, error) {
	switch input.For {
	case "timer":
		if (len(input.After) == 0) == (len(input.At) == 0) {
			return workflowsessionRuntime.WorkflowWait{}, errors.New(
				"timer wait requires exactly one of after or at",
			)
		}
		output := workflowsessionRuntime.WorkflowWait{}
		if len(input.After) != 0 {
			value, err := compileWorkflowValue(input.After)
			if err != nil {
				return workflowsessionRuntime.WorkflowWait{}, err
			}
			output.After = &value
		}
		if len(input.At) != 0 {
			value, err := compileWorkflowValue(input.At)
			if err != nil {
				return workflowsessionRuntime.WorkflowWait{}, err
			}
			output.At = &value
		}
		return output, nil

	case "event":
		if input.Subscription == "" {
			return workflowsessionRuntime.WorkflowWait{}, errors.New(
				"event wait requires a subscription",
			)
		}
		output := workflowsessionRuntime.WorkflowEventWait{
			Subscription: input.Subscription,
		}
		if len(input.Match) != 0 {
			value, err := compileWorkflowValue(input.Match)
			if err != nil {
				return workflowsessionRuntime.WorkflowWait{}, err
			}
			output.Match = &value
		}
		if input.Consume != nil {
			output.Consume = *input.Consume
		}
		return workflowsessionRuntime.WorkflowWait{Event: &output}, nil

	case "channel":
		if input.Channel == "" {
			return workflowsessionRuntime.WorkflowWait{}, errors.New(
				"channel wait requires a channel",
			)
		}
		output := workflowsessionRuntime.WorkflowChannelWait{
			Channel: input.Channel,
		}
		if len(input.Cursor) != 0 {
			value, err := compileWorkflowValue(input.Cursor)
			if err != nil {
				return workflowsessionRuntime.WorkflowWait{}, err
			}
			output.Cursor = &value
		}
		if len(input.Match) != 0 {
			value, err := compileWorkflowValue(input.Match)
			if err != nil {
				return workflowsessionRuntime.WorkflowWait{}, err
			}
			output.Match = &value
		}
		if input.Consume != nil {
			output.Consume = *input.Consume
		}
		return workflowsessionRuntime.WorkflowWait{Channel: &output}, nil

	case "completion":
		if len(input.Handle) == 0 {
			return workflowsessionRuntime.WorkflowWait{}, errors.New(
				"completion wait requires a handle",
			)
		}
		handle, err := compileWorkflowValue(input.Handle)
		if err != nil {
			return workflowsessionRuntime.WorkflowWait{}, err
		}
		return workflowsessionRuntime.WorkflowWait{
			Completion: &workflowsessionRuntime.WorkflowCompletionWait{
				Handle: handle,
			},
		}, nil

	case "human":
		if input.Assignees == nil || len(input.ResponseSchema) == 0 {
			return workflowsessionRuntime.WorkflowWait{}, errors.New(
				"human wait requires assignees and a response schema",
			)
		}
		responseSchema, err := compileWorkflowSchema(document, input.ResponseSchema)
		if err != nil {
			return workflowsessionRuntime.WorkflowWait{}, err
		}
		output := workflowsessionRuntime.WorkflowHumanWait{
			ResponseSchema: responseSchema,
		}
		if len(input.Assignees.Users) != 0 {
			value, err := compileWorkflowValue(input.Assignees.Users)
			if err != nil {
				return workflowsessionRuntime.WorkflowWait{}, err
			}
			output.Users = &value
		}
		if len(input.Assignees.Roles) != 0 {
			value, err := compileWorkflowValue(input.Assignees.Roles)
			if err != nil {
				return workflowsessionRuntime.WorkflowWait{}, err
			}
			output.Roles = &value
		}
		request, err := compileWorkflowValue(input.Request)
		if err != nil {
			return workflowsessionRuntime.WorkflowWait{}, err
		}
		output.Request = request
		return workflowsessionRuntime.WorkflowWait{Human: &output}, nil

	default:
		return workflowsessionRuntime.WorkflowWait{}, unsupportedWorkflowOperation(
			"wait",
			input.For,
		)
	}
}

func workflowCallModes(values []string) []workflowsessionRuntime.WorkflowCallMode {
	output := make([]workflowsessionRuntime.WorkflowCallMode, len(values))
	for index, value := range values {
		output[index] = workflowsessionRuntime.WorkflowCallMode(value)
	}
	return output
}
