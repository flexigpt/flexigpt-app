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
	WorkflowRevision      basesession.Revision         `json:"revision"`
	WorkflowUpdatedAt     time.Time                    `json:"updatedAt,omitzero"`
	Activities            []Activity                   `json:"activities,omitempty"`
	Executions            []Execution                  `json:"executions,omitempty"`
	ConversationOwnership []ConversationOwnershipState `json:"conversationOwnership,omitempty"`
	Triggers              []TriggerRegistration        `json:"triggers,omitempty"`
	WorkflowEventSequence uint64                       `json:"eventSequence"`
	WorkflowCommands      []CommandRecord              `json:"commands,omitempty"`
}

func CloneState(value State) State {
	return jsonutil.CloneJSONInValue(value)
}

// StateFromSession extracts only Workflow-owned durable facts from the
// runtime composite. The composite Session is never written as a second
// normal-session document. Persistence owns the following snapshot boundary.
func StateFromSession(value Session) State {
	return State{
		WorkflowRevision:      value.WorkflowRevision,
		WorkflowUpdatedAt:     value.WorkflowUpdatedAt,
		Activities:            value.Timeline,
		Executions:            value.Executions,
		ConversationOwnership: value.ConversationOwnership,
		Triggers:              value.Triggers,
		WorkflowEventSequence: value.WorkflowEventSequence,
		WorkflowCommands:      value.WorkflowCommands,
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

	return Session{
		Session:               base,
		WorkflowRevision:      workflow.WorkflowRevision,
		WorkflowUpdatedAt:     workflow.WorkflowUpdatedAt,
		Timeline:              workflow.Activities,
		Executions:            workflow.Executions,
		ConversationOwnership: workflow.ConversationOwnership,
		Triggers:              workflow.Triggers,
		WorkflowEventSequence: workflow.WorkflowEventSequence,
		WorkflowCommands:      workflow.WorkflowCommands,
	}, nil
}

func (s State) Validate(base basesession.Session) error {
	value, err := SessionFromBase(base, s)
	if err != nil {
		return err
	}
	return value.Validate()
}

func RequireBaseSessionState(value *basesession.Session) error {
	if value == nil {
		return errors.New("workflow session requires canonical base state")
	}
	return value.Validate()
}
