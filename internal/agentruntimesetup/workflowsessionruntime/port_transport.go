package workflowsessionruntime

import (
	"errors"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

func validateLLMPortTransport(
	item workflowsessionRuntime.WorkItem,
) error {
	for _, plan := range item.Ports {
		if plan.Direction == workflowsessionRuntime.WorkflowPortDirectionInput {
			return errors.New("model and agent WorkItems do not accept workflow input ports")
		}
		if plan.Direction == workflowsessionRuntime.WorkflowPortDirectionOutput &&
			!plan.Stream {
			return errors.New(
				"model and agent final ports belong to the child ProgramFrame, not the LLM WorkItem",
			)
		}
	}
	return nil
}

func validateToolPortTransport(
	item workflowsessionRuntime.WorkItem,
) error {
	for _, plan := range item.Ports {
		if plan.Direction == workflowsessionRuntime.WorkflowPortDirectionInput {
			return errors.New("tool workItems do not accept workflow input ports")
		}
		if plan.Direction == workflowsessionRuntime.WorkflowPortDirectionOutput &&
			plan.Stream {
			return errors.New("tool workItems do not support streamed output ports")
		}
	}
	return nil
}
