package workflowsession

import (
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type WorkflowProjection struct {
	SchemaVersion   string                          `json:"schemaVersion"`
	SessionID       basesession.SessionID           `json:"sessionID"`
	SessionRevision basesession.Revision            `json:"workflowRevision"`
	Activities      []Activity                      `json:"activities"`
	Presentations   []WorkflowExecutionPresentation `json:"presentations"`

	// Executions was a raw Workflow runtime document projection. It is no
	// longer populated or serialized. Consumers use Presentations instead.
	Executions     []Execution                    `json:"-"`
	Responses      []WorkflowResponsePresentation `json:"responses"`
	MessageOrigins []WorkflowMessageOrigin        `json:"messageOrigins"`

	Publications           []ConversationPublicationProjection `json:"publications"`
	DestinationPreferences []WorkflowDestinationPreferenceSet  `json:"destinationPreferences"`
	Triggers               []TriggerRegistrationPresentation   `json:"triggers"`
	StepOutcomes           []WorkflowStepOutcomeProjection     `json:"stepOutcomes"`
}

type ConversationPublicationProjection struct {
	CommandID   basesession.CommandID            `json:"commandID"`
	ExecutionID ExecutionID                      `json:"executionID,omitempty"`
	Boundary    basesession.ConversationBoundary `json:"boundary"`
	State       ConversationPublicationState     `json:"state"`
	MessageIDs  []basesession.MessageID          `json:"messageIDs,omitempty"`
	Error       *SanitizedError                  `json:"error,omitempty"`
	UpdatedAt   int64                            `json:"updatedAtUnixMilli"`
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
	session = jsonutil.CloneJSONInValue(session)
	normalizeLegacyBaseTurnAdmissions(&session)

	output := WorkflowProjection{
		SchemaVersion:          basesession.SchemaVersion,
		SessionID:              session.ID,
		SessionRevision:        session.WorkflowRevision,
		Activities:             []Activity{},
		Executions:             []Execution{},
		Presentations:          []WorkflowExecutionPresentation{},
		Responses:              BuildWorkflowResponsePresentations(session),
		MessageOrigins:         BuildWorkflowMessageOrigins(session),
		Publications:           []ConversationPublicationProjection{},
		DestinationPreferences: jsonutil.CloneJSONInValue(session.DestinationPreferences),
		Triggers:               []TriggerRegistrationPresentation{},
		StepOutcomes:           []WorkflowStepOutcomeProjection{},
	}
	for _, activity := range session.Timeline {
		switch activity.Kind {
		case ActivityKindWorkflow, ActivityKindAction, ActivityKindWait:
			output.Activities = append(output.Activities, activity)
		default:
		}
	}
	for _, publication := range session.Publications {
		output.Publications = append(
			output.Publications,
			ConversationPublicationProjection{
				CommandID:   publication.CommandID,
				ExecutionID: publication.ExecutionID,
				Boundary:    publication.Boundary,
				State:       publication.State,
				MessageIDs:  append([]basesession.MessageID(nil), publication.MessageIDs...),
				Error:       cloneWorkflowSanitizedError(publication.Error),
				UpdatedAt:   publication.UpdatedAt.UnixMilli(),
			},
		)
	}
	for _, execution := range session.Executions {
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
			presentation := BuildExecutionPresentation(
				execution,
				output.Publications,
			)
			for index := range presentation.Actions {
				presentation.Actions[index].ExpectedWorkflowRevision = session.WorkflowRevision
			}
			output.Presentations = append(
				output.Presentations,
				presentation,
			)
		}
	}
	for _, trigger := range session.Triggers {
		output.Triggers = append(
			output.Triggers,
			BuildTriggerRegistrationPresentation(trigger),
		)
	}
	sortTriggerPresentations(output.Triggers)
	return output
}
