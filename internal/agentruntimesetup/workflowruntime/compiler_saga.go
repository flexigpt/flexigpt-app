package workflowruntime

import (
	"errors"
	"fmt"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowSaga(
	document workflowv1.WorkflowDocument,
	input workflowv1.Saga,
) (workflowsessionRuntime.WorkflowSaga, error) {
	block, err := compileWorkflowBlock(document, input.Do)
	if err != nil {
		return workflowsessionRuntime.WorkflowSaga{}, err
	}

	policy := workflowsessionRuntime.CompensationErrorPolicyContinue
	if input.CompensationErrors != "" {
		policy = workflowsessionRuntime.CompensationErrorPolicy(
			input.CompensationErrors,
		)
	}
	concurrency := 1
	if input.Concurrency != nil {
		concurrency = *input.Concurrency
	}

	output := workflowsessionRuntime.WorkflowSaga{
		CompensateOn: make(
			[]workflowsessionRuntime.WorkflowSagaOutcome,
			0,
			len(input.CompensateOn),
		),
		CompensationErrors: policy,
		Concurrency:        concurrency,
		Do:                 block,
	}
	if len(input.CompensateOn) == 0 {
		output.CompensateOn = []workflowsessionRuntime.WorkflowSagaOutcome{
			workflowsessionRuntime.WorkflowSagaOutcomeFailed,
			workflowsessionRuntime.WorkflowSagaOutcomeCancelled,
		}
	}
	for _, value := range input.CompensateOn {
		switch value {
		case string(workflowsessionRuntime.WorkflowSagaOutcomeFailed):
			output.CompensateOn = append(
				output.CompensateOn,
				workflowsessionRuntime.WorkflowSagaOutcomeFailed,
			)
		case string(workflowsessionRuntime.WorkflowSagaOutcomeCancelled):
			output.CompensateOn = append(
				output.CompensateOn,
				workflowsessionRuntime.WorkflowSagaOutcomeCancelled,
			)
		case "uncertain":
			return workflowsessionRuntime.WorkflowSaga{}, errors.New(
				"workflow saga does not compensate uncertain effects before reconciliation",
			)
		default:
			return workflowsessionRuntime.WorkflowSaga{}, fmt.Errorf(
				"workflow saga compensation outcome %q is invalid",
				value,
			)
		}
	}
	return output, nil
}
