package workflowsession

import (
	"context"
	"errors"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/chattrace"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	submissionRetryDelay              = time.Second
	conversationEditSupersededMessage = "workflow execution was superseded by an edited conversation message"
)

type SessionSubmissionState string

const (
	SessionSubmissionStatePendingInput SessionSubmissionState = "pendingInput"
	SessionSubmissionStateStarting     SessionSubmissionState = "starting"
	SessionSubmissionStateStarted      SessionSubmissionState = "started"
	SessionSubmissionStateFailed       SessionSubmissionState = "failed"
)

type SessionSubmission struct {
	CommandID             basesession.CommandID                  `json:"commandID"`
	ExecutionID           ExecutionID                            `json:"executionID"`
	InputCommandID        basesession.CommandID                  `json:"inputCommandID,omitempty"`
	StartCommandID        basesession.CommandID                  `json:"startCommandID"`
	Origin                WorkflowExecutionOrigin                `json:"origin"`
	Program               ProgramSnapshot                        `json:"program"`
	ExecutionLimits       *ExecutionBudget                       `json:"executionLimits,omitempty"`
	PreparedInput         *basesession.PreparedConversationInput `json:"preparedInput,omitempty"`
	AdmittedInputBoundary *basesession.ConversationBoundary      `json:"admittedInputBoundary,omitempty"`
	// SessionDefaults is a separate BaseSession update obligation. It can be
	// present for foreground and direct-only submissions without changing the
	// invocation-scoped configuration captured by the submitted Execution.
	SessionDefaults                     *basesession.SessionConfiguration `json:"sessionDefaults,omitempty"`
	SessionDefaultsCommandID            basesession.CommandID             `json:"sessionDefaultsCommandID,omitempty"`
	SessionDefaultsExpectedBaseRevision *basesession.Revision             `json:"sessionDefaultsExpectedBaseRevision,omitempty"`
	DestinationPreferenceChanges        []WorkflowDestinationOverride     `json:"destinationPreferenceChanges,omitempty"`
	State                               SessionSubmissionState            `json:"state"`
	Error                               *SanitizedError                   `json:"error,omitempty"`
	CreatedAt                           time.Time                         `json:"createdAt"`
	UpdatedAt                           time.Time                         `json:"updatedAt"`
}

func (s SessionSubmissionState) Terminal() bool {
	switch s {
	case SessionSubmissionStateStarted, SessionSubmissionStateFailed:
		return true
	default:
		return false
	}
}

func (s SessionSubmission) Validate(sessionID basesession.SessionID) error {
	if err := basesession.ValidateID(
		"workflow submission command id",
		string(s.CommandID),
	); err != nil {
		return err
	}
	if err := validateID(
		"workflow submission execution id",
		string(s.ExecutionID),
	); err != nil {
		return err
	}
	if err := basesession.ValidateID(
		"workflow submission start command id",
		string(s.StartCommandID),
	); err != nil {
		return err
	}
	if s.Origin.Foreground {
		if err := basesession.ValidateID(
			"workflow submission input command id",
			string(s.InputCommandID),
		); err != nil {
			return err
		}
	}
	if err := s.Origin.Validate(); err != nil {
		return err
	}
	if err := validateSubmissionAdmittedInputBoundary(s.Origin, s.AdmittedInputBoundary); err != nil {
		return err
	}
	if s.ExecutionLimits != nil {
		if err := s.ExecutionLimits.Validate(); err != nil {
			return err
		}
	}
	if s.SessionDefaults != nil {
		if err := basesession.ValidateID(
			"workflow submission Session defaults command id",
			string(s.SessionDefaultsCommandID),
		); err != nil {
			return err
		}
		if s.SessionDefaultsExpectedBaseRevision == nil {
			return errors.New(
				"workflow submission Session defaults has no expected Base revision",
			)
		}
	} else if s.SessionDefaultsCommandID != "" ||
		s.SessionDefaultsExpectedBaseRevision != nil {
		return errors.New(
			"workflow submission has Session-default command facts without defaults",
		)
	}
	for _, preference := range s.DestinationPreferenceChanges {
		if err := preference.Validate(); err != nil {
			return err
		}
	}
	if s.CreatedAt.IsZero() || s.UpdatedAt.IsZero() {
		return errors.New("workflow submission timestamps are required")
	}

	switch s.State {
	case SessionSubmissionStatePendingInput:
		if !s.Origin.Foreground || s.PreparedInput == nil {
			return errors.New(
				"pending input submission has no foreground input",
			)
		}
		if *s.AdmittedInputBoundary != s.PreparedInput.ResultBoundary {
			return errors.New(
				"pending input submission boundary differs from prepared input",
			)
		}
		if err := validateSubmissionPreparedInput(
			sessionID,
			s.ExecutionID,
			s.Origin,
			*s.PreparedInput,
		); err != nil {
			return err
		}
		if _, err := validatePreparedWorkflowStartProgram(s.Program); err != nil {
			return err
		}

	case SessionSubmissionStateStarting:
		if s.Origin.Foreground && s.PreparedInput != nil {
			if err := validateSubmissionPreparedInput(
				sessionID,
				s.ExecutionID,
				s.Origin,
				*s.PreparedInput,
			); err != nil {
				return err
			}
			if *s.AdmittedInputBoundary != s.PreparedInput.ResultBoundary {
				return errors.New(
					"starting submission boundary differs from prepared input",
				)
			}
		}
		if _, err := validatePreparedWorkflowStartProgram(s.Program); err != nil {
			return err
		}

	case SessionSubmissionStateStarted:
		if s.Error != nil || s.PreparedInput != nil ||
			s.ExecutionLimits != nil ||
			s.Program.InterpreterID != "" ||
			s.Program.InterpreterVersion != 0 ||
			len(s.Program.Payload) != 0 ||
			s.SessionDefaults != nil ||
			s.SessionDefaultsCommandID != "" ||
			s.SessionDefaultsExpectedBaseRevision != nil ||
			len(s.DestinationPreferenceChanges) != 0 {
			return errors.New(
				"started workflow submission retains active admission payload",
			)
		}

	case SessionSubmissionStateFailed:
		if s.Error == nil || s.PreparedInput != nil ||
			s.ExecutionLimits != nil ||
			s.Program.InterpreterID != "" ||
			s.Program.InterpreterVersion != 0 ||
			len(s.Program.Payload) != 0 ||
			s.SessionDefaults != nil ||
			s.SessionDefaultsCommandID != "" ||
			s.SessionDefaultsExpectedBaseRevision != nil ||
			len(s.DestinationPreferenceChanges) != 0 {
			return errors.New(
				"failed workflow submission has invalid terminal facts",
			)
		}
		if err := validateReconciliationError(s.Error); err != nil {
			return err
		}

	default:
		return errors.New("workflow submission state is invalid")
	}
	return nil
}

func validateSubmissionAdmittedInputBoundary(
	origin WorkflowExecutionOrigin,
	boundary *basesession.ConversationBoundary,
) error {
	if !origin.Foreground {
		if boundary != nil {
			return errors.New(
				"non-foreground workflow submission has an admitted input boundary",
			)
		}
		return nil
	}
	if boundary == nil || boundary.MessageID == "" {
		return errors.New(
			"foreground workflow submission has no admitted input boundary",
		)
	}
	if boundary.MessageID != origin.InputMessageID {
		return errors.New(
			"workflow submission input boundary differs from execution origin",
		)
	}
	return nil
}

func validateSubmissionPreparedInput(
	sessionID basesession.SessionID,
	executionID ExecutionID,
	origin WorkflowExecutionOrigin,
	input basesession.PreparedConversationInput,
) error {
	if input.SessionID != sessionID {
		return errors.New(
			"workflow submission input belongs to another Session",
		)
	}
	if input.Current.ID != origin.InputMessageID ||
		input.Current.InputOwner == nil ||
		input.Current.InputOwner.Category !=
			basesession.TurnOwnerCategoryExternal ||
		input.Current.InputOwner.ID !=
			"workflow-execution:"+string(executionID) {
		return errors.New(
			"workflow submission input owner differs from execution",
		)
	}
	return nil
}

func mutableSessionSubmission(
	session *Session,
	commandID basesession.CommandID,
) *SessionSubmission {
	if session == nil {
		return nil
	}
	for index := range session.Submissions {
		if session.Submissions[index].CommandID == commandID {
			return &session.Submissions[index]
		}
	}
	return nil
}

func activeForegroundSubmission(
	session *Session,
) *SessionSubmission {
	if session == nil {
		return nil
	}
	for index := range session.Submissions {
		submission := &session.Submissions[index]
		if submission.State.Terminal() ||
			!submission.Origin.Foreground {
			continue
		}
		return submission
	}
	return nil
}

func (r *Runtime) supersedeForegroundSubmissionsLocked(
	session *Session,
	replacementExecutionID ExecutionID,
	reason string,
) {
	if r == nil || session == nil {
		return
	}

	now := r.now()
	failure := &SanitizedError{
		Code:     "conversation_replaced",
		Category: ErrorCategoryCancellation,
		Message:  firstText(reason, conversationEditSupersededMessage),
	}
	for index := range session.Submissions {
		submission := &session.Submissions[index]
		if submission.State.Terminal() ||
			!submission.Origin.Foreground ||
			submission.ExecutionID == replacementExecutionID {
			continue
		}

		submission.State = SessionSubmissionStateFailed
		submission.Program = ProgramSnapshot{}
		submission.PreparedInput = nil
		submission.ExecutionLimits = nil
		submission.SessionDefaults = nil
		submission.SessionDefaultsCommandID = ""
		submission.SessionDefaultsExpectedBaseRevision = nil
		submission.DestinationPreferenceChanges = nil
		submission.Error = cloneWorkflowSanitizedError(failure)
		submission.UpdatedAt = now

		if session.ForegroundSubmissionID == submission.CommandID {
			session.ForegroundSubmissionID = ""
		}
		updateSubmissionReceiptLocked(
			session,
			submission.CommandID,
			func(receipt *CommandReceipt) {
				receipt.Accepted = false
				receipt.Pending = false
				receipt.Message = failure.Message
			},
		)
	}
}

func validateSubmissionOriginSelection(
	session *Session,
	origin WorkflowExecutionOrigin,
) error {
	if session == nil || session.WorkflowSelection == nil {
		return errors.New("session has no selected Workflow")
	}
	selection := session.WorkflowSelection
	if selection.Generation != origin.BindingGeneration ||
		selection.Workflow.RootID != origin.Workflow.RootID ||
		selection.Workflow.ArtifactID != origin.Workflow.ArtifactID {
		return errors.New(
			"selected Workflow changed while submission was prepared; retry",
		)
	}
	return nil
}

func (r *Runtime) SubmitSessionWork(
	ctx context.Context,
	command SubmitSessionWorkCommand,
) (*CommandReceipt, error) {
	if command.Meta.ID == "" {
		return nil, errors.New(errCommandIDRequired)
	}
	if err := command.Origin.Validate(); err != nil {
		return nil, err
	}
	if command.Origin.ReplacesMessageID != "" &&
		command.Origin.InputMessageID != command.Origin.ReplacesMessageID {
		return nil, errors.New(
			"replacement workflow execution must retain the replaced user message identity",
		)
	}
	if _, err := validatePreparedWorkflowStartProgram(command.Program); err != nil {
		return nil, err
	}
	if command.Origin.Foreground {
		if command.PreparedInput == nil {
			return nil, errors.New(
				"foreground workflow submission requires prepared conversation input",
			)
		}
		if command.Origin.InputMessageID != command.PreparedInput.Current.ID {
			return nil, errors.New(
				"submission input message differs from workflow origin",
			)
		}
	} else if command.PreparedInput != nil {
		return nil, errors.New(
			"non-foreground workflow submission cannot admit conversation input",
		)
	}
	if command.SessionDefaults != nil {
		if err := basesession.ValidateID(
			"workflow submission Session defaults command id",
			string(command.SessionDefaultsCommandID),
		); err != nil {
			return nil, err
		}
		if command.SessionDefaultsExpectedBaseRevision == nil {
			return nil, errors.New(
				"workflow submission Session defaults requires an expected Base revision",
			)
		}
	} else if command.SessionDefaultsCommandID != "" ||
		command.SessionDefaultsExpectedBaseRevision != nil {
		return nil, errors.New(
			"workflow submission has Session-default command facts without defaults",
		)
	}
	for _, preference := range command.DestinationPreferenceChanges {
		if err := preference.Validate(); err != nil {
			return nil, err
		}
	}

	receipt, err := r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			if message := workflowSessionAdmissionMessage(session); message != "" {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   message,
				}, nil
			}
			if mutableSessionExecution(session, command.ExecutionID) != nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "execution id already exists",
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
			if err := validateSubmissionOriginSelection(
				session,
				command.Origin,
			); err != nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   err.Error(),
				}, nil
			}

			replacesConversation := command.Origin.Foreground &&
				command.Origin.ReplacesMessageID != ""
			if command.Origin.Foreground {
				if !replacesConversation &&
					(activeForegroundExecution(session) != nil ||
						activeForegroundSubmission(session) != nil) {
					return &CommandReceipt{
						CommandID: command.Meta.ID,
						SessionID: session.ID,
						Message:   "foreground session work is already active",
					}, nil
				}
				if replacesConversation {
					r.supersedeForegroundConversationWorkLocked(
						ctx,
						session,
						command.ExecutionID,
						conversationEditSupersededMessage,
					)
				}
			}

			now := r.now()
			var admittedInputBoundary *basesession.ConversationBoundary
			if command.Origin.Foreground {
				boundary := command.PreparedInput.ResultBoundary
				admittedInputBoundary = &boundary
			}
			submission := SessionSubmission{
				CommandID:   command.Meta.ID,
				ExecutionID: command.ExecutionID,
				InputCommandID: basesession.CommandID(
					"workflow-submit-input:" + string(command.Meta.ID),
				),
				StartCommandID: basesession.CommandID(
					"workflow-submit-start:" + string(command.Meta.ID),
				),
				Origin:                command.Origin,
				Program:               command.Program,
				ExecutionLimits:       command.ExecutionLimits,
				PreparedInput:         command.PreparedInput,
				AdmittedInputBoundary: admittedInputBoundary,
				SessionDefaults: jsonutil.CloneJSONInValue(
					command.SessionDefaults,
				),
				SessionDefaultsCommandID: command.SessionDefaultsCommandID,
				SessionDefaultsExpectedBaseRevision: jsonutil.CloneJSONInValue(
					command.SessionDefaultsExpectedBaseRevision,
				),
				DestinationPreferenceChanges: jsonutil.CloneJSONInValue(
					command.DestinationPreferenceChanges,
				),
				State:     SessionSubmissionStateStarting,
				CreatedAt: now,
				UpdatedAt: now,
			}
			if command.Origin.Foreground {
				submission.State = SessionSubmissionStatePendingInput
				session.ForegroundSubmissionID = command.Meta.ID
			}
			session.Submissions = append(session.Submissions, submission)
			r.touchSessionLocked(session)

			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				Pending:         true,
				SessionID:       session.ID,
				ExecutionID:     command.ExecutionID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted {
		return receipt, err
	}

	r.dispatchNewSubmissionImmediately(ctx, command.SessionID, command.Meta.ID)
	return receipt, nil
}

func (r *Runtime) resumePendingSubmissions(ctx context.Context) {
	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return
	}

	pending := make([]struct {
		sessionID basesession.SessionID
		commandID basesession.CommandID
	}, 0)
	for sessionID, session := range r.sessions {
		if session.Closing != nil {
			continue
		}
		for _, submission := range session.Submissions {
			if submission.State.Terminal() {
				continue
			}
			pending = append(pending, struct {
				sessionID basesession.SessionID
				commandID basesession.CommandID
			}{
				sessionID: sessionID,
				commandID: submission.CommandID,
			})
		}
	}
	r.mu.RUnlock()

	for _, submission := range pending {
		r.scheduleSubmission(
			context.WithoutCancel(ctx),
			submission.sessionID,
			submission.commandID,
		)
	}
}

// dispatchNewSubmissionImmediately starts a newly committed submission without
// artificial retry latency. "scheduleSubmission" remains the delayed path for
// transient dependency, persistence, and recovery failures.
//
// Keep this separate from scheduleSubmission. A future refactor must not
// accidentally reintroduce submissionRetryDelay into the first user send.
func (r *Runtime) dispatchNewSubmissionImmediately(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) {
	if r == nil || commandID == "" {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}

	r.launchAsync("WorkflowSession initial submission admission", func() {
		r.dispatchSubmission(context.WithoutCancel(ctx), sessionID, commandID)
	}, nil)
}

func (r *Runtime) scheduleSubmission(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) {
	if r == nil || commandID == "" {
		return
	}
	r.launchAsync("WorkflowSession submission admission", func() {
		timer := time.NewTimer(submissionRetryDelay)
		defer timer.Stop()

		select {
		case <-r.lifecycleCtx.Done():
			return
		case <-timer.C:
		}
		r.dispatchSubmission(
			context.WithoutCancel(ctx),
			sessionID,
			commandID,
		)
	}, nil)
}

func (r *Runtime) dispatchSubmission(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) {
	submission, service, found := r.submissionSnapshot(
		sessionID,
		commandID,
	)
	if !found || submission.State.Terminal() {
		return
	}

	chattrace.Log(
		"workflow-runtime.submission.dispatch",
		"sessionID", sessionID,
		"commandID", commandID,
		"state", submission.State,
	)
	if service == nil {
		r.scheduleSubmission(ctx, sessionID, commandID)
		return
	}

	if submission.SessionDefaults != nil {
		// The Base default update is an independent durable obligation. It is
		// delivered before foreground input admission, while the prepared input
		// retains only invocation-scoped defaults and its conversation boundary.
		receipt, defaultsErr := service.UpdateSessionConfiguration(
			ctx,
			basesession.UpdateSessionConfigurationCommand{
				Meta: basesession.CommandMeta{
					ID:                      submission.SessionDefaultsCommandID,
					ExpectedSessionRevision: submission.SessionDefaultsExpectedBaseRevision,
				},
				SessionID: sessionID,
				Defaults:  *submission.SessionDefaults,
			},
		)
		if defaultsErr != nil {
			r.scheduleSubmission(ctx, sessionID, commandID)
			return
		}
		if receipt == nil || !receipt.Accepted {
			message := "Base Session defaults update was rejected"
			if receipt != nil && receipt.Message != "" {
				message = receipt.Message
			}
			r.failSubmission(
				ctx,
				sessionID,
				commandID,
				"submission_defaults_rejected",
				errors.New(message),
			)
			return
		}
		base, readErr := service.GetSession(ctx, sessionID)
		if readErr != nil {
			r.scheduleSubmission(ctx, sessionID, commandID)
			return
		}
		if syncErr := r.SynchronizeBaseSession(ctx, base); syncErr != nil {
			r.scheduleSubmission(ctx, sessionID, commandID)
			return
		}
	}

	if submission.Origin.Foreground {
		base, err := service.GetSession(ctx, sessionID)
		if err != nil {
			r.scheduleSubmission(ctx, sessionID, commandID)
			return
		}

		admitted, inputErr := submissionInputAdmitted(base, submission)
		if inputErr != nil {
			r.failSubmission(
				ctx,
				sessionID,
				commandID,
				"submission_input_conflict",
				inputErr,
			)
			return
		}
		if !admitted {
			if submission.PreparedInput == nil {
				r.failSubmission(
					ctx,
					sessionID,
					commandID,
					"submission_input_missing",
					errors.New(
						"submission has no prepared conversation input",
					),
				)
				return
			}

			receipt, admitErr := service.AdmitConversationInput(
				ctx,
				basesession.AdmitConversationInputCommand{
					Meta: basesession.CommandMeta{
						ID: submission.InputCommandID,
					},
					SessionID: sessionID,
					Prepared:  *submission.PreparedInput,
				},
			)
			if admitErr != nil {
				r.scheduleSubmission(ctx, sessionID, commandID)
				return
			}
			if receipt == nil || !receipt.Accepted {
				message := "Base conversation input admission was rejected"
				if receipt != nil && receipt.Message != "" {
					message = receipt.Message
				}
				r.failSubmission(
					ctx,
					sessionID,
					commandID,
					"submission_input_rejected",
					errors.New(message),
				)
				return
			}

			base, admitErr = service.GetSession(ctx, sessionID)
			if admitErr != nil {
				r.scheduleSubmission(ctx, sessionID, commandID)
				return
			}
		}
		if err := r.SynchronizeBaseSession(ctx, base); err != nil {
			r.scheduleSubmission(ctx, sessionID, commandID)
			return
		}
	}

	if !r.markSubmissionStarting(ctx, sessionID, commandID) {
		return
	}
	submission, service, found = r.submissionSnapshot(sessionID, commandID)
	if !found || submission.State.Terminal() || service == nil {
		return
	}

	chattrace.Log(
		"workflow-runtime.submission.start-workflow",
		"sessionID", sessionID,
		"commandID", commandID,
		"executionID", submission.ExecutionID,
	)
	receipt, startErr := r.StartWorkflow(
		ctx,
		StartWorkflowCommand{
			Meta: CommandMeta{
				ID: submission.StartCommandID,
			},
			SessionID:       sessionID,
			ExecutionID:     submission.ExecutionID,
			Program:         submission.Program,
			Origin:          &submission.Origin,
			ExecutionLimits: submission.ExecutionLimits,
		},
	)
	chattrace.Log(
		"workflow-runtime.submission.start-workflow-receipt",
		"sessionID", sessionID,
		"commandID", commandID,
		"executionID", submission.ExecutionID,
		"accepted", receipt != nil && receipt.Accepted,
		"pending", receipt != nil && receipt.Pending,
		"error", startErr,
	)
	if startErr != nil {
		r.scheduleSubmission(ctx, sessionID, commandID)
		return
	}
	if receipt == nil || !receipt.Accepted {
		message := "Workflow execution admission was rejected"
		if receipt != nil && receipt.Message != "" {
			message = receipt.Message
		}
		r.failSubmission(
			ctx,
			sessionID,
			commandID,
			"workflow_submission_rejected",
			errors.New(message),
		)
		return
	}

	r.completeSubmission(
		ctx,
		sessionID,
		commandID,
		receipt.ExecutionID,
	)
}

func (r *Runtime) submissionSnapshot(
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) (SessionSubmission, BaseTurnService, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return SessionSubmission{}, nil, false
	}
	session := r.sessions[sessionID]
	if session == nil {
		return SessionSubmission{}, nil, false
	}
	submission := mutableSessionSubmission(session, commandID)
	if submission == nil {
		return SessionSubmission{}, nil, false
	}
	return jsonutil.CloneJSONInValue(*submission), r.baseTurns, true
}

func submissionInputAdmitted(
	base basesession.Session,
	submission SessionSubmission,
) (bool, error) {
	for _, message := range base.Conversation.Messages {
		if message.ID != submission.Origin.InputMessageID {
			continue
		}
		if message.Role != basesession.MessageRoleUser ||
			message.InputOwner == nil ||
			message.InputOwner.Category !=
				basesession.TurnOwnerCategoryExternal ||
			message.InputOwner.ID !=
				"workflow-execution:"+string(submission.ExecutionID) {
			return false, errors.New(
				"existing submission message belongs to another owner",
			)
		}
		expectedBoundary := submission.AdmittedInputBoundary
		if expectedBoundary == nil && submission.PreparedInput != nil {
			expectedBoundary = &submission.PreparedInput.ResultBoundary
		}
		if expectedBoundary != nil &&
			basesession.ConversationBoundaryForSession(base) != *expectedBoundary {
			return false, errors.New("admitted submission input has an unexpected conversation boundary")
		}
		return true, nil
	}
	return false, nil
}

func (r *Runtime) markSubmissionStarting(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return false
	}
	session := r.sessions[sessionID]
	if session == nil {
		return false
	}
	submission := mutableSessionSubmission(session, commandID)
	if session.Closing != nil ||
		submission == nil || submission.State.Terminal() {
		return false
	}
	if submission.State != SessionSubmissionStatePendingInput &&
		submission.State != SessionSubmissionStateStarting {
		return false
	}
	if submission.State == SessionSubmissionStateStarting &&
		submission.PreparedInput == nil {
		return true
	}

	previous := jsonutil.CloneJSONInValue(*session)
	submission.State = SessionSubmissionStateStarting
	submission.SessionDefaults = nil
	submission.SessionDefaultsCommandID = ""
	submission.SessionDefaultsExpectedBaseRevision = nil
	submission.PreparedInput = nil
	submission.UpdatedAt = r.now()
	r.touchSessionLocked(session)
	if err := r.persistLocked(
		ctx,
		checkpointReasonSubmissionInputAdmitted,
		session,
	); err != nil {
		*session = previous
		r.scheduleSubmission(ctx, sessionID, commandID)
		return false
	}
	r.publishLocked(ctx, session, "", RuntimeEventSessionChanged)
	return true
}

func (r *Runtime) completeSubmission(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
	executionID ExecutionID,
) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return
	}
	session := r.sessions[sessionID]
	if session == nil {
		return
	}
	submission := mutableSessionSubmission(session, commandID)
	if submission == nil || submission.State.Terminal() {
		return
	}

	chattrace.Log(
		"workflow-runtime.submission.completed",
		"sessionID", sessionID,
		"commandID", commandID,
		"executionID", executionID,
	)
	previous := jsonutil.CloneJSONInValue(*session)
	submission.State = SessionSubmissionStateStarted
	submission.ExecutionID = executionID
	if len(submission.DestinationPreferenceChanges) != 0 {
		applyWorkflowDestinationPreferenceChangesLocked(
			session,
			submission.Origin.Workflow.Selection(),
			submission.DestinationPreferenceChanges,
			r.now(),
		)
	}
	submission.DestinationPreferenceChanges = nil
	submission.Program = ProgramSnapshot{}
	submission.PreparedInput = nil
	submission.ExecutionLimits = nil
	submission.Error = nil
	submission.UpdatedAt = r.now()
	if session.ForegroundSubmissionID == commandID {
		session.ForegroundSubmissionID = ""
	}
	updateSubmissionReceiptLocked(
		session,
		commandID,
		func(receipt *CommandReceipt) {
			receipt.Pending = false
			receipt.ExecutionID = executionID
			receipt.Message = ""
		},
	)
	r.touchSessionLocked(session)
	if err := r.persistLocked(
		ctx,
		checkpointReasonSubmissionStarted,
		session,
	); err != nil {
		*session = previous
		r.scheduleSubmission(ctx, sessionID, commandID)
		return
	}
	r.armSessionExecutionTimersLocked(ctx, session)
	r.publishLocked(ctx, session, executionID, RuntimeEventExecutionChanged)
}

func (r *Runtime) failSubmission(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
	code string,
	cause error,
) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return
	}
	session := r.sessions[sessionID]
	if session == nil {
		return
	}
	submission := mutableSessionSubmission(session, commandID)
	if submission == nil || submission.State.Terminal() {
		return
	}

	chattrace.Error(
		"workflow-runtime.submission.failed",
		cause,
		"sessionID", sessionID,
		"commandID", commandID,
		"code", code,
	)
	previous := jsonutil.CloneJSONInValue(*session)
	failure := ClassifyDomainError(
		cause,
		code,
		ErrorCategoryExecution,
	)
	submission.State = SessionSubmissionStateFailed
	submission.Program = ProgramSnapshot{}
	submission.PreparedInput = nil
	submission.ExecutionLimits = nil
	submission.SessionDefaults = nil
	submission.SessionDefaultsCommandID = ""
	submission.SessionDefaultsExpectedBaseRevision = nil
	submission.DestinationPreferenceChanges = nil
	submission.Error = failure
	submission.UpdatedAt = r.now()

	// Put a visible failure activity into the authoritative Workflow timeline so snapshot
	// observation shows the terminal admission failure.
	session.Timeline = append(session.Timeline, Activity{
		ID:          ActivityID(r.newID()),
		Kind:        ActivityKindWorkflow,
		Visibility:  ActivityVisibilityBoth,
		CreatedAt:   submission.UpdatedAt,
		ExecutionID: submission.ExecutionID,
		Workflow: &WorkflowActivity{
			Phase:   WorkflowActivityPhaseStarted,
			Summary: "Submission failed before a response could start.",
			Output:  jsonutil.MustCanonicalValue(nil),
			Error:   cloneWorkflowSanitizedError(failure),
		},
	})

	if session.ForegroundSubmissionID == commandID {
		session.ForegroundSubmissionID = ""
	}
	updateSubmissionReceiptLocked(
		session,
		commandID,
		func(receipt *CommandReceipt) {
			// The command was persisted, but the requested response did not
			// start. Later readers must see a terminal failure, not success.
			receipt.Accepted = false
			receipt.Pending = false
			receipt.Message = failure.Message
		},
	)
	r.touchSessionLocked(session)
	if err := r.persistLocked(
		ctx,
		checkpointReasonSubmissionFailed,
		session,
	); err != nil {
		*session = previous
		r.scheduleSubmission(ctx, sessionID, commandID)
		return
	}
	r.publishLocked(ctx, session, "", RuntimeEventSessionChanged)
}

func updateSubmissionReceiptLocked(
	session *Session,
	commandID basesession.CommandID,
	mutate func(*CommandReceipt),
) {
	if session == nil || mutate == nil {
		return
	}
	for index := range session.WorkflowCommands {
		record := &session.WorkflowCommands[index]
		if record.ID != commandID {
			continue
		}
		mutate(&record.Receipt)
		return
	}
}

func (r *Runtime) normalizeSessionSubmissionsLocked(
	session *Session,
) (bool, error) {
	if session == nil {
		return false, errors.New("submission session is unavailable")
	}

	changed := false
	active := basesession.CommandID("")
	for index := range session.Submissions {
		submission := &session.Submissions[index]
		if submission.State == SessionSubmissionStateStarting &&
			mutableSessionExecution(session, submission.ExecutionID) != nil {
			submission.State = SessionSubmissionStateStarted
			if len(submission.DestinationPreferenceChanges) != 0 {
				applyWorkflowDestinationPreferenceChangesLocked(
					session,
					submission.Origin.Workflow.Selection(),
					submission.DestinationPreferenceChanges,
					r.now(),
				)
			}
			submission.DestinationPreferenceChanges = nil
			submission.Program = ProgramSnapshot{}
			submission.PreparedInput = nil
			submission.ExecutionLimits = nil
			submission.SessionDefaults = nil
			submission.SessionDefaultsCommandID = ""
			submission.SessionDefaultsExpectedBaseRevision = nil
			submission.Error = nil
			submission.UpdatedAt = r.now()
			updateSubmissionReceiptLocked(
				session,
				submission.CommandID,
				func(receipt *CommandReceipt) {
					receipt.Pending = false
					receipt.ExecutionID = submission.ExecutionID
					receipt.Message = ""
				},
			)
			changed = true
		}

		if submission.State.Terminal() || !submission.Origin.Foreground {
			continue
		}
		if active != "" {
			return false, errors.New(
				"session has more than one active foreground submission",
			)
		}
		active = submission.CommandID
	}

	if session.ForegroundSubmissionID != active {
		session.ForegroundSubmissionID = active
		changed = true
	}
	return changed, nil
}
