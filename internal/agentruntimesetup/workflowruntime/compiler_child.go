package workflowruntime

import (
	"errors"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowChildOwnership(
	input workflowv1.Ownership,
) (workflowsessionRuntime.WorkflowChildOwnership, error) {
	owner, err := compileWorkflowValue(input.Owner)
	if err != nil {
		return workflowsessionRuntime.WorkflowChildOwnership{}, err
	}
	budget, err := compileWorkflowExecutionBudget(input.Budgets)
	if err != nil {
		return workflowsessionRuntime.WorkflowChildOwnership{}, err
	}
	return workflowsessionRuntime.WorkflowChildOwnership{
		Owner:            owner,
		CancelWithParent: input.CancelWithParent,
		Budget:           budget,
	}, nil
}

func compileWorkflowExecutionBudget(
	input workflowv1.Limits,
) (workflowsessionRuntime.ExecutionBudget, error) {
	output := workflowsessionRuntime.ExecutionBudget{
		StepExecutions: valueOrZero(input.StepExecutions),
		CallAttempts:   valueOrZero(input.CallAttempts),
		WorkflowDepth:  valueOrZero(input.WorkflowDepth),
		Concurrency:    valueOrZero(input.Concurrency),
		ModelTokens:    valueOrZero(input.ModelTokens),
		MessageCount:   valueOrZero(input.MessageCount),
		MessageBytes:   valueOrZero(input.MessageBytes),
		EventCount:     valueOrZero(input.EventCount),
		EventBytes:     valueOrZero(input.EventBytes),
	}

	var err error
	if input.Duration != "" {
		output.Duration, err = workflowsessionRuntime.ParseWorkflowDuration(input.Duration)
		if err != nil {
			return workflowsessionRuntime.ExecutionBudget{}, err
		}
	}
	if input.CleanupDuration != "" {
		output.CleanupDuration, err = workflowsessionRuntime.ParseWorkflowDuration(
			input.CleanupDuration,
		)
		if err != nil {
			return workflowsessionRuntime.ExecutionBudget{}, err
		}
	}
	if input.Cost != nil {
		if input.Cost.Amount < 0 || input.Cost.Currency == "" {
			return workflowsessionRuntime.ExecutionBudget{}, errors.New(
				"workflow child budget cost is invalid",
			)
		}
		output.Cost = &workflowsessionRuntime.ExecutionBudgetCost{
			Amount:   input.Cost.Amount,
			Currency: input.Cost.Currency,
		}
	}
	return output, nil
}

func valueOrZero(value *int) int {
	if value == nil {
		return 0
	}
	return *value
}
