package workflowsession

import (
	"errors"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// State is the durable Workflow extension for one canonical BaseSession.
// It intentionally contains no Session title, normal-session defaults,
// normal conversation, attachment source references, or normal turn state.
// Its revision, event sequence, and command ledger are Workflow-scoped.
type State struct {
	WorkflowInitialized    bool                               `json:"workflowInitialized"`
	WorkflowRevision       basesession.Revision               `json:"revision"`
	WorkflowSelection      *WorkflowSelection                 `json:"workflowSelection,omitempty"`
	WorkflowInitialization *SessionInitialization             `json:"workflowInitialization,omitempty"`
	Closing                *SessionClosing                    `json:"closing,omitempty"`
	ForegroundExecutionID  ExecutionID                        `json:"foregroundExecutionID,omitempty"`
	ForegroundSubmissionID basesession.CommandID              `json:"foregroundSubmissionID,omitempty"`
	DestinationPreferences []WorkflowDestinationPreferenceSet `json:"destinationPreferences,omitempty"`
	Submissions            []SessionSubmission                `json:"submissions,omitempty"`
	Publications           []ConversationPublication          `json:"publications,omitempty"`
	WorkflowUpdatedAt      time.Time                          `json:"updatedAt,omitzero"`
	Activities             []Activity                         `json:"activities,omitempty"`
	Executions             []Execution                        `json:"executions,omitempty"`
	ConversationOwnership  []ConversationOwnershipState       `json:"conversationOwnership,omitempty"`
	Triggers               []TriggerRegistration              `json:"triggers,omitempty"`
	WorkflowEventSequence  uint64                             `json:"eventSequence"`
	WorkflowCommands       []CommandRecord                    `json:"commands,omitempty"`
}

func CloneState(value State) State {
	return jsonutil.CloneJSONInValue(value)
}

// StateFromSession extracts only Workflow-owned durable facts from the
// runtime composite. The composite Session is never written as a second
// normal-session document. Persistence owns the following snapshot boundary.
func StateFromSession(value Session) State {
	value = jsonutil.CloneJSONInValue(value)
	normalizeLegacyBaseTurnAdmissions(&value)

	return State{
		WorkflowInitialized:    value.WorkflowInitialized,
		WorkflowRevision:       value.WorkflowRevision,
		WorkflowSelection:      cloneWorkflowSelection(value.WorkflowSelection),
		WorkflowInitialization: cloneSessionInitialization(value.WorkflowInitialization),
		Closing:                value.Closing,
		ForegroundExecutionID:  value.ForegroundExecutionID,
		ForegroundSubmissionID: value.ForegroundSubmissionID,
		DestinationPreferences: jsonutil.CloneJSONInValue(value.DestinationPreferences),
		Submissions:            cloneSessionSubmissions(value.Submissions),
		Publications:           value.Publications,
		WorkflowUpdatedAt:      value.WorkflowUpdatedAt,
		Activities:             value.Timeline,
		Executions:             value.Executions,
		ConversationOwnership:  value.ConversationOwnership,
		Triggers:               jsonutil.CloneJSONInValue(value.Triggers),
		WorkflowEventSequence:  value.WorkflowEventSequence,
		WorkflowCommands:       value.WorkflowCommands,
	}
}

// SessionFromBase composes a runtime-only Workflow view from one canonical
// BaseSession and an optional Workflow extension State.
func SessionFromBase(
	base basesession.Session,
	workflow State,
) (Session, error) {
	if strings.TrimSpace(string(base.ID)) == "" {
		return Session{}, errors.New("workflow session requires canonical base state")
	}

	workflow = CloneState(workflow)
	output := Session{
		Session:                base,
		WorkflowInitialized:    workflow.WorkflowInitialized,
		WorkflowRevision:       workflow.WorkflowRevision,
		WorkflowSelection:      cloneWorkflowSelection(workflow.WorkflowSelection),
		WorkflowInitialization: cloneSessionInitialization(workflow.WorkflowInitialization),
		Closing:                workflow.Closing,
		ForegroundExecutionID:  workflow.ForegroundExecutionID,
		ForegroundSubmissionID: workflow.ForegroundSubmissionID,
		DestinationPreferences: jsonutil.CloneJSONInValue(workflow.DestinationPreferences),
		Submissions:            cloneSessionSubmissions(workflow.Submissions),
		Publications:           workflow.Publications,
		WorkflowUpdatedAt:      workflow.WorkflowUpdatedAt,
		Timeline:               workflow.Activities,
		Executions:             workflow.Executions,
		ConversationOwnership:  workflow.ConversationOwnership,
		Triggers:               jsonutil.CloneJSONInValue(workflow.Triggers),
		WorkflowEventSequence:  workflow.WorkflowEventSequence,
		WorkflowCommands:       workflow.WorkflowCommands,
	}
	normalizeLegacyBaseTurnAdmissions(&output)
	return output, nil
}

func (s State) Validate(base basesession.Session) error {
	value, err := SessionFromBase(base, s)
	if err != nil {
		return err
	}
	return value.Validate()
}

func cloneWorkflowSelection(
	value *WorkflowSelection,
) *WorkflowSelection {
	if value == nil {
		return nil
	}
	copyValue := cloneWorkflowSelectionValue(*value)
	return &copyValue
}

func cloneSessionSubmissions(
	values []SessionSubmission,
) []SessionSubmission {
	return jsonutil.CloneJSONInValue(values)
}

func RequireBaseSessionState(value *basesession.Session) error {
	if value == nil {
		return errors.New("workflow session requires canonical base state")
	}
	return value.Validate()
}

// normalizeLegacyBaseTurnAdmissions repairs records written before Current
// became an optional foreground-admission field. It also removes the legacy
// explicit CurrentMessageID duplicate. Both facts are derived solely from the
// admission shape and do not change Base Turn execution meaning.
func normalizeLegacyBaseTurnAdmissions(session *Session) bool {
	if session == nil {
		return false
	}

	changed := false
	for executionIndex := range session.Executions {
		execution := &session.Executions[executionIndex]
		for itemIndex := range execution.WorkItems {
			work := execution.WorkItems[itemIndex].Input.BaseTurn
			if work == nil || work.Admission == nil {
				continue
			}

			admission := work.Admission
			if admission.Conversation != nil {
				if admission.Current != nil {
					admission.Current = nil
					changed = true
				}
				continue
			}

			if admission.CurrentMessageID != "" {
				admission.CurrentMessageID = ""
				changed = true
			}
		}
	}
	return changed
}
