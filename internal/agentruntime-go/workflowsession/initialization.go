package workflowsession

import (
	"context"
	"errors"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const sessionInitializationRetryDelay = time.Second

func (v WorkflowInitializationPayload) Validate() error {
	if err := basesession.ValidateArtifactSelection(v.Workflow); err != nil {
		return err
	}
	if err := basesession.ValidateID(
		"workflow initialization completion command id",
		string(v.CompletionCommandID),
	); err != nil {
		return err
	}
	return validateWorkflowBindingSelections(v.Bindings)
}

func (v SessionInitialization) Validate() error {
	if err := basesession.ValidateID(
		"workflow initialization command id",
		string(v.CommandID),
	); err != nil {
		return err
	}
	if err := basesession.ValidateID(
		"workflow initialization completion command id",
		string(v.CompletionCommandID),
	); err != nil {
		return err
	}
	if err := v.Selection.Validate(); err != nil {
		return err
	}
	if v.RequestedAt.IsZero() || v.UpdatedAt.IsZero() {
		return errors.New("workflow initialization timestamps are required")
	}
	return nil
}

func cloneSessionInitialization(
	value *SessionInitialization,
) *SessionInitialization {
	if value == nil {
		return nil
	}
	output := *value
	output.Selection = cloneWorkflowSelectionValue(value.Selection)
	return &output
}

func sessionInitializationFromBase(
	base basesession.Session,
) (*SessionInitialization, bool, error) {
	intent := base.Initialization
	if intent == nil ||
		intent.Kind != WorkflowInitializationIntentKind {
		return nil, false, nil
	}
	if err := intent.Validate(); err != nil {
		return nil, false, err
	}

	var payload WorkflowInitializationPayload
	if err := jsonutil.DecodeCanonicalInto(intent.Payload, &payload); err != nil {
		return nil, false, err
	}
	if err := payload.Validate(); err != nil {
		return nil, false, err
	}

	selection := WorkflowSelection{
		Workflow:   payload.Workflow,
		Bindings:   payload.Bindings,
		Generation: 1,
		UpdatedAt:  base.CreatedAt,
	}
	if err := selection.Validate(); err != nil {
		return nil, false, err
	}

	return &SessionInitialization{
		CommandID:           intent.CommandID,
		CompletionCommandID: payload.CompletionCommandID,
		Selection:           selection,
		RequestedAt:         base.CreatedAt,
		UpdatedAt:           base.CreatedAt,
	}, true, nil
}

func (r *Runtime) BeginSessionInitialization(
	ctx context.Context,
	command BeginSessionInitializationCommand,
) (*CommandReceipt, error) {
	if err := basesession.ValidateArtifactSelection(command.Workflow); err != nil {
		return nil, err
	}
	if err := validateWorkflowBindingSelections(command.Bindings); err != nil {
		return nil, err
	}
	if err := basesession.ValidateID(
		"workflow initialization completion command id",
		string(command.CompletionCommandID),
	); err != nil {
		return nil, err
	}

	receipt, err := r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			now := r.now()
			selection := WorkflowSelection{
				Workflow:   command.Workflow,
				Bindings:   command.Bindings,
				Generation: 1,
				UpdatedAt:  now,
			}

			if session.WorkflowInitialized {
				if session.WorkflowSelection == nil ||
					!workflowSelectionsEqual(
						*session.WorkflowSelection,
						selection,
					) {
					return &CommandReceipt{
						CommandID: command.Meta.ID,
						SessionID: session.ID,
						Message:   "session initialization is already complete with another Workflow selection",
					}, nil
				}
				return &CommandReceipt{
					CommandID:       command.Meta.ID,
					Accepted:        true,
					SessionID:       session.ID,
					SessionRevision: workflowSessionRevision(session),
				}, nil
			}

			if current := session.WorkflowInitialization; current != nil {
				if current.CommandID != command.Meta.ID ||
					current.CompletionCommandID != command.CompletionCommandID ||
					!workflowSelectionsEqual(current.Selection, selection) {
					return &CommandReceipt{
						CommandID: command.Meta.ID,
						SessionID: session.ID,
						Message:   "session initialization is owned by another command",
					}, nil
				}
				current.UpdatedAt = now
				r.touchSessionLocked(session)
				return &CommandReceipt{
					CommandID:       command.Meta.ID,
					Accepted:        true,
					Pending:         true,
					SessionID:       session.ID,
					SessionRevision: workflowSessionRevision(session),
				}, nil
			}

			session.WorkflowInitialization = &SessionInitialization{
				CommandID:           command.Meta.ID,
				CompletionCommandID: command.CompletionCommandID,
				Selection:           selection,
				RequestedAt:         now,
				UpdatedAt:           now,
			}
			r.touchSessionLocked(session)
			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				Pending:         true,
				SessionID:       session.ID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted {
		return receipt, err
	}

	r.scheduleSessionInitialization(
		ctx,
		command.SessionID,
		command.CompletionCommandID,
	)
	return receipt, nil
}

func (r *Runtime) CompleteSessionInitialization(
	ctx context.Context,
	command CompleteSessionInitializationCommand,
) (*CommandReceipt, error) {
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

			initialization := session.WorkflowInitialization
			if initialization == nil {
				if session.WorkflowInitialized {
					return &CommandReceipt{
						CommandID:       command.Meta.ID,
						Accepted:        true,
						SessionID:       session.ID,
						SessionRevision: workflowSessionRevision(session),
					}, nil
				}
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "workflow initialization is unavailable",
				}, nil
			}
			if initialization.CommandID != command.InitializationCommandID ||
				initialization.CompletionCommandID != command.Meta.ID {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "workflow initialization command differs from the durable initialization intent",
				}, nil
			}

			selection := initialization.Selection
			selection.UpdatedAt = r.now()
			session.WorkflowSelection = &selection
			session.WorkflowInitialized = true
			session.WorkflowInitialization = nil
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

func (r *Runtime) resumePendingSessionInitializations(
	ctx context.Context,
) {
	if r == nil {
		return
	}

	r.mu.RLock()
	pending := make([]struct {
		sessionID  basesession.SessionID
		completion basesession.CommandID
	}, 0)
	for sessionID, session := range r.sessions {
		if session.WorkflowInitialized ||
			session.WorkflowInitialization == nil ||
			session.Closing != nil {
			continue
		}
		pending = append(pending, struct {
			sessionID  basesession.SessionID
			completion basesession.CommandID
		}{
			sessionID:  sessionID,
			completion: session.WorkflowInitialization.CompletionCommandID,
		})
	}
	r.mu.RUnlock()

	for _, value := range pending {
		r.scheduleSessionInitialization(
			context.WithoutCancel(ctx),
			value.sessionID,
			value.completion,
		)
	}
}

func (r *Runtime) scheduleSessionInitialization(
	ctx context.Context,
	sessionID basesession.SessionID,
	completionCommandID basesession.CommandID,
) {
	if r == nil || completionCommandID == "" {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}

	r.launchAsync("WorkflowSession initialization completion", func() {
		timer := time.NewTimer(sessionInitializationRetryDelay)
		defer timer.Stop()

		select {
		case <-r.lifecycleCtx.Done():
			return
		case <-timer.C:
		}

		r.mu.RLock()
		session := r.sessions[sessionID]
		if r.closed ||
			session == nil ||
			session.WorkflowInitialization == nil ||
			session.WorkflowInitialization.CompletionCommandID != completionCommandID ||
			session.Closing != nil {
			r.mu.RUnlock()
			return
		}
		initializationCommandID := session.WorkflowInitialization.CommandID
		r.mu.RUnlock()

		receipt, err := r.CompleteSessionInitialization(
			context.WithoutCancel(ctx),
			CompleteSessionInitializationCommand{
				Meta: CommandMeta{
					ID: completionCommandID,
				},
				SessionID:               sessionID,
				InitializationCommandID: initializationCommandID,
			},
		)
		if err != nil {
			r.scheduleSessionInitialization(
				context.WithoutCancel(ctx),
				sessionID,
				completionCommandID,
			)
			return
		}
		if receipt == nil || !receipt.Accepted {
			return
		}
	}, nil)
}
