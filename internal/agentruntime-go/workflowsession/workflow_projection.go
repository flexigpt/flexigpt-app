package workflowsession

import (
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type WorkflowProjection struct {
	SchemaVersion   string                          `json:"schemaVersion"`
	SessionID       basesession.SessionID           `json:"sessionID"`
	SessionRevision basesession.Revision            `json:"sessionRevision"`
	Activities      []Activity                      `json:"activities"`
	Executions      []Execution                     `json:"executions"`
	StepOutcomes    []WorkflowStepOutcomeProjection `json:"stepOutcomes"`
}

type WorkflowStepOutcomeProjection struct {
	ExecutionID ExecutionID           `json:"executionID"`
	FrameID     ProgramFrameID        `json:"frameID"`
	Outcomes    []WorkflowStepOutcome `json:"outcomes"`
}

// BuildWorkflowProjection derives Workflow-only graph facts from the optional
// Workflow extension. It never projects BaseSession conversation state.
func BuildWorkflowProjection(
	session Session,
) WorkflowProjection {
	value := jsonutil.CloneJSONInValue(session)
	output := WorkflowProjection{
		SchemaVersion:   SchemaVersion,
		SessionID:       value.ID,
		SessionRevision: value.WorkflowRevision,
		Activities:      []Activity{},
		Executions:      []Execution{},
		StepOutcomes:    []WorkflowStepOutcomeProjection{},
	}
	for _, activity := range value.Timeline {
		switch activity.Kind {
		case ActivityKindWorkflow, ActivityKindAction, ActivityKindWait:
			output.Activities = append(output.Activities, activity)
		default:
		}
	}
	for _, execution := range value.Executions {
		workflowExecution := false
		for _, frame := range execution.ProgramFrames {
			if frame.Program.InterpreterID != WorkflowInterpreterID {
				continue
			}
			workflowExecution = true
			state, err := jsonutil.DecodeCanonicalValue[WorkflowState](
				frame.State.Data,
			)
			if err != nil {
				continue
			}
			output.StepOutcomes = append(
				output.StepOutcomes,
				WorkflowStepOutcomeProjection{
					ExecutionID: execution.ID,
					FrameID:     frame.ID,
					Outcomes:    cloneWorkflowStepOutcomes(state.Outcomes),
				},
			)
		}
		if workflowExecution {
			output.Executions = append(output.Executions, execution)
		}
	}
	return output
}
