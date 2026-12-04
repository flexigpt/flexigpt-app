package workflowsession

import (
	"errors"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// State is the durable Workflow extension for one canonical BaseSession.
// It intentionally contains no Session title, normal-session defaults,
// normal conversation, attachment source references, or normal turn state.
type State struct {
	Revision              basesession.Revision         `json:"revision"`
	Activities            []Activity                   `json:"activities,omitempty"`
	Executions            []Execution                  `json:"executions,omitempty"`
	ConversationOwnership []ConversationOwnershipState `json:"conversationOwnership,omitempty"`
	Triggers              []TriggerRegistration        `json:"triggers,omitempty"`
	EventSequence         uint64                       `json:"eventSequence"`
	Commands              []CommandRecord              `json:"commands,omitempty"`
}

func CloneState(value State) State {
	return jsonutil.CloneJSONInValue(value)
}

// StateFromSession extracts only Workflow-owned durable facts from the
// runtime composite. The composite Session is never written as a second
// normal-session document.
func StateFromSession(value Session) State {
	return CloneState(State{
		Revision:              value.Revision,
		Activities:            value.Timeline,
		Executions:            value.Executions,
		ConversationOwnership: value.ConversationOwnership,
		Triggers:              value.Triggers,
		EventSequence:         value.EventSequence,
		Commands:              value.Commands,
	})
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

	state := CloneState(workflow)
	if state.Revision == 0 {
		state.Revision = base.Revision
	}
	revision := max(state.Revision, base.Revision)

	value := Session{
		ID:                    base.ID,
		Revision:              revision,
		Title:                 base.Title,
		CreatedAt:             base.CreatedAt,
		UpdatedAt:             base.UpdatedAt,
		Defaults:              basesession.InvocationDefaultsFromConfiguration(base.Defaults),
		Timeline:              state.Activities,
		Executions:            state.Executions,
		ConversationOwnership: state.ConversationOwnership,
		Triggers:              state.Triggers,
		EventSequence:         state.EventSequence,
		Commands:              state.Commands,
	}
	if value.EventSequence < base.EventSequence {
		value.EventSequence = base.EventSequence
	}
	return value, nil
}

func (s State) Validate(base basesession.Session) error {
	_, err := SessionFromBase(base, s)
	return err
}

func RequireBaseSessionState(value *basesession.Session) error {
	if value == nil {
		return errors.New("workflow session requires canonical base state")
	}
	return value.Validate()
}
