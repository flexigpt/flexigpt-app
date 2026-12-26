package workflowsession

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func cloneWorkflowSelectionValue(value WorkflowSelection) WorkflowSelection {
	output := value
	output.Bindings = maps.Clone(value.Bindings)
	return output
}

func workflowSelectionsEqual(
	left WorkflowSelection,
	right WorkflowSelection,
) bool {
	return left.Workflow == right.Workflow &&
		maps.Equal(left.Bindings, right.Bindings)
}

func expectedBindingGenerationMessage(
	session *Session,
	meta CommandMeta,
) string {
	if meta.ExpectedBindingGeneration == nil {
		return ""
	}
	current := basesession.Revision(0)
	if session != nil && session.WorkflowSelection != nil {
		current = session.WorkflowSelection.Generation
	}
	if current == *meta.ExpectedBindingGeneration {
		return ""
	}
	return fmt.Sprintf(
		"workflow binding generation mismatch: expected %d, current %d",
		*meta.ExpectedBindingGeneration,
		current,
	)
}

func workflowSessionAdmissionMessage(session *Session) string {
	if session == nil {
		return "workflow session is unavailable"
	}
	if session.Closing != nil {
		return workflowClosing
	}
	if session.WorkflowInitialization != nil {
		return "workflow session initialization is in progress"
	}
	if !session.WorkflowInitialized || session.WorkflowSelection == nil {
		return "workflow session initialization is incomplete"
	}
	return ""
}

func activeForegroundExecution(
	session *Session,
) *Execution {
	if session == nil {
		return nil
	}
	for index := range session.Executions {
		execution := &session.Executions[index]
		if execution.State.Terminal() ||
			execution.Origin == nil ||
			!execution.Origin.Foreground {
			continue
		}
		return execution
	}
	return nil
}

func (r *Runtime) normalizeForegroundExecutionLocked(
	session *Session,
) (bool, error) {
	if session == nil {
		return false, errors.New("foreground execution session is unavailable")
	}

	active := activeForegroundExecution(session)
	if active == nil {
		if session.ForegroundExecutionID == "" {
			return false, nil
		}
		session.ForegroundExecutionID = ""
		return true, nil
	}

	for index := range session.Executions {
		current := &session.Executions[index]
		if current.ID == active.ID ||
			current.State.Terminal() ||
			current.Origin == nil ||
			!current.Origin.Foreground {
			continue
		}
		return false, errors.New(
			"session has more than one active foreground execution",
		)
	}

	if session.ForegroundExecutionID == active.ID {
		return false, nil
	}
	session.ForegroundExecutionID = active.ID
	return true, nil
}

func (r *Runtime) validateWorkflowStartOriginLocked(
	session *Session,
	executionID ExecutionID,
	origin *WorkflowExecutionOrigin,
) error {
	if origin == nil {
		return nil
	}
	if err := origin.Validate(); err != nil {
		return err
	}
	if session == nil {
		return errors.New(
			"workflow execution origin session is unavailable",
		)
	}
	if !origin.Foreground {
		return nil
	}

	if active := activeForegroundExecution(session); active != nil {
		return fmt.Errorf(
			"foreground execution %q is still active",
			active.ID,
		)
	}

	// Composer-owned workflow-data submissions are foreground work even when
	// they deliberately have no shared conversation message.
	if origin.InputMessageID == "" {
		return nil
	}

	var message *basesession.ConversationMessage
	for index := range session.Conversation.Messages {
		if session.Conversation.Messages[index].ID == origin.InputMessageID {
			message = &session.Conversation.Messages[index]
			break
		}
	}
	if message == nil || message.Role != basesession.MessageRoleUser {
		return errors.New(
			"foreground workflow execution input message is unavailable",
		)
	}
	if message.InputOwner == nil ||
		message.InputOwner.Category != basesession.TurnOwnerCategoryExternal ||
		message.InputOwner.ID != "workflow-execution:"+string(executionID) {
		return errors.New(
			"foreground workflow execution input owner is invalid",
		)
	}
	return nil
}

func (r *Runtime) GetWorkflowDestinationPreferences(
	_ context.Context,
	sessionID basesession.SessionID,
	workflow basesession.ArtifactSelection,
) (WorkflowDestinationPreferenceSet, bool, error) {
	if r == nil {
		return WorkflowDestinationPreferenceSet{}, false, ErrRuntimeClosed
	}
	if err := basesession.ValidateArtifactSelection(workflow); err != nil {
		return WorkflowDestinationPreferenceSet{}, false, err
	}

	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed {
		return WorkflowDestinationPreferenceSet{}, false, ErrRuntimeClosed
	}
	session := r.sessions[sessionID]
	if session == nil {
		return WorkflowDestinationPreferenceSet{}, false, ErrSessionNotFound
	}
	for _, preference := range session.DestinationPreferences {
		if preference.Workflow.RootID != workflow.RootID ||
			preference.Workflow.ArtifactID != workflow.ArtifactID {
			continue
		}
		return jsonutil.CloneJSONInValue(preference), true, nil
	}
	return WorkflowDestinationPreferenceSet{}, false, nil
}

// ApplyWorkflowDestinationPreferenceChanges applies sparse set and clear
// changes without mutating the caller's current slice. Clear removes only the
// named destination preference. It does not mean that an omitted field clears
// a value.
func ApplyWorkflowDestinationPreferenceChanges(
	current []WorkflowDestinationOverride,
	changes []WorkflowDestinationOverride,
) []WorkflowDestinationOverride {
	if len(changes) == 0 {
		return jsonutil.CloneJSONInValue(current)
	}

	output := jsonutil.CloneJSONInValue(current)
	index := make(map[string]int, len(output))
	for position, override := range output {
		index[workflowDestinationPreferenceKey(override)] = position
	}
	for _, change := range changes {
		key := workflowDestinationPreferenceKey(change)
		position, found := index[key]
		switch change.State {
		case WorkflowDestinationOverrideClear:
			if !found {
				continue
			}
			output = append(output[:position], output[position+1:]...)
			clear(index)
			for next, override := range output {
				index[workflowDestinationPreferenceKey(override)] = next
			}
		case WorkflowDestinationOverrideSet:
			if found {
				output[position] = change
				continue
			}
			index[key] = len(output)
			output = append(output, change)
		}
	}
	return output
}

func applyWorkflowDestinationPreferenceChangesLocked(
	session *Session,
	workflow basesession.ArtifactSelection,
	changes []WorkflowDestinationOverride,
	now time.Time,
) {
	if session == nil || len(changes) == 0 {
		return
	}
	index := -1
	for current := range session.DestinationPreferences {
		if session.DestinationPreferences[current].Workflow.RootID == workflow.RootID &&
			session.DestinationPreferences[current].Workflow.ArtifactID == workflow.ArtifactID {
			index = current
			break
		}
	}

	value := WorkflowDestinationPreferenceSet{Workflow: workflow}
	if index >= 0 {
		value = session.DestinationPreferences[index]
	}
	value.Overrides = ApplyWorkflowDestinationPreferenceChanges(
		value.Overrides,
		changes,
	)
	value.UpdatedAt = now

	if len(value.Overrides) == 0 {
		if index >= 0 {
			session.DestinationPreferences = append(
				session.DestinationPreferences[:index],
				session.DestinationPreferences[index+1:]...,
			)
		}
		return
	}
	if index >= 0 {
		session.DestinationPreferences[index] = value
		return
	}
	session.DestinationPreferences = append(
		session.DestinationPreferences,
		value,
	)
}

func (r *Runtime) SetWorkflowDestinationPreferences(
	ctx context.Context,
	command SetWorkflowDestinationPreferencesCommand,
) (*CommandReceipt, error) {
	if err := basesession.ValidateArtifactSelection(command.Workflow); err != nil {
		return nil, err
	}
	for _, override := range command.Overrides {
		if err := override.Validate(); err != nil {
			return nil, err
		}
	}

	return r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			for current := range session.DestinationPreferences {
				if session.DestinationPreferences[current].Workflow.RootID ==
					command.Workflow.RootID &&
					session.DestinationPreferences[current].Workflow.ArtifactID ==
						command.Workflow.ArtifactID {
					break
				}
			}

			applyWorkflowDestinationPreferenceChangesLocked(
				session,
				command.Workflow,
				command.Overrides,
				r.now(),
			)
			r.touchSessionLocked(session)
			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				SessionID:       session.ID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
}

func workflowDestinationPreferenceKey(
	value WorkflowDestinationOverride,
) string {
	return string(value.Destination.Kind) + "\x00" +
		value.Destination.CallPath + "\x00" +
		value.Destination.BindingKey
}

func (r *Runtime) SelectWorkflow(
	ctx context.Context,
	command SelectWorkflowCommand,
) (*CommandReceipt, error) {
	if err := basesession.ValidateArtifactSelection(command.Workflow); err != nil {
		return nil, err
	}
	if err := validateWorkflowBindingSelections(command.Bindings); err != nil {
		return nil, err
	}

	return r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			if session.Closing != nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   workflowClosing,
				}, nil
			}
			if session.WorkflowInitialization != nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "workflow selection is unavailable while session initialization is in progress",
				}, nil
			}
			if message := expectedBindingGenerationMessage(
				session,
				command.Meta,
			); message != "" {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   message,
				}, nil
			}
			next := WorkflowSelection{
				Workflow: command.Workflow,
				Bindings: command.Bindings,
			}
			if current := session.WorkflowSelection; current != nil {
				next.Generation = current.Generation
				if !workflowSelectionsEqual(*current, next) {
					next.Generation++
				}
			}
			if next.Generation == 0 {
				next.Generation = 1
			}
			next.UpdatedAt = r.now()

			if err := next.Validate(); err != nil {
				return nil, err
			}
			session.WorkflowSelection = &next
			session.WorkflowInitialized = true
			r.touchSessionLocked(session)

			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				SessionID:       session.ID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
}

func (r *Runtime) GetWorkflowSelection(
	_ context.Context,
	id basesession.SessionID,
) (WorkflowSelection, error) {
	if r == nil {
		return WorkflowSelection{}, ErrRuntimeClosed
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return WorkflowSelection{}, ErrRuntimeClosed
	}
	session := r.sessions[id]
	if session == nil {
		return WorkflowSelection{}, ErrSessionNotFound
	}
	if !session.WorkflowInitialized ||
		session.WorkflowSelection == nil {
		return WorkflowSelection{}, errors.New(
			"session has no selected Workflow",
		)
	}
	return cloneWorkflowSelectionValue(*session.WorkflowSelection), nil
}

func validateWorkflowBindingSelections(
	values map[string]basesession.ArtifactSelection,
) error {
	for name, selection := range values {
		if err := validateID("workflow binding name", name); err != nil {
			return err
		}
		if err := basesession.ValidateArtifactSelection(selection); err != nil {
			return err
		}
	}
	return nil
}
