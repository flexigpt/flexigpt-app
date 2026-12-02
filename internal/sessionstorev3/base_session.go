package sessionstorev3

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	sessionv3Runtime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/sessionv3"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

type (
	BaseSessionID       string
	TurnID              string
	MessageID           string
	ModelOperationID    string
	ToolCallID          string
	TurnState           string
	ModelOperationState string
)

// BaseSession is the durable normal-chat aggregate. It has one Conversation
// and an ordered set of Turns. It does not use Workflow execution structures
// to represent normal chat state.
type BaseSession struct {
	ID            BaseSessionID            `json:"id"`
	Revision      uint64                   `json:"revision"`
	Title         string                   `json:"title,omitempty"`
	CreatedAt     time.Time                `json:"createdAt"`
	UpdatedAt     time.Time                `json:"updatedAt"`
	Defaults      BaseSessionConfiguration `json:"defaults"`
	Conversation  Conversation             `json:"conversation"`
	Turns         []Turn                   `json:"turns"`
	EventSequence uint64                   `json:"eventSequence"`
}

type BaseSessionConfiguration sessionRuntime.SessionConfiguration

type Conversation struct {
	Messages []ConversationMessage `json:"messages"`
}

type ConversationMessage struct {
	ID                  MessageID                            `json:"id"`
	CreatedAt           time.Time                            `json:"createdAt"`
	Role                string                               `json:"role"`
	Status              string                               `json:"status,omitempty"`
	Text                string                               `json:"text,omitempty"`
	Attachments         []attachmentRuntime.AttachmentHandle `json:"attachments,omitempty"`
	AttachmentsHydrated bool                                 `json:"attachmentsHydrated,omitempty"`
	ProtocolInputs      []json.RawMessage                    `json:"protocolInputs,omitempty"`
	ProtocolOutputs     []json.RawMessage                    `json:"protocolOutputs,omitempty"`
	ToolResults         []ToolResult                         `json:"toolResults,omitempty"`
	AppContext          []AppContext                         `json:"appContext,omitempty"`
	InjectedContext     []string                             `json:"injectedContext,omitempty"`
	ModelOperationID    ModelOperationID                     `json:"modelOperationID,omitempty"`
	Error               *OperationError                      `json:"error,omitempty"`
	Metadata            json.RawMessage                      `json:"metadata,omitempty"`
	RuntimeMetadata     json.RawMessage                      `json:"runtimeMetadata,omitempty"`
}

type (
	ToolResult       sessionRuntime.ToolResult
	AppContext       sessionRuntime.AppContextUpdate
	OperationError   sessionRuntime.OperationError
	ModelPreparation sessionRuntime.OperationPreparation
	TurnDriverState  sessionRuntime.DriverState
	TurnSkillState   sessionRuntime.SkillSessionState
	TurnControls     sessionRuntime.AutomationControls
	TurnLimits       sessionRuntime.RunLimits
	TurnUsage        sessionRuntime.RunUsage
	TurnOutcome      sessionRuntime.RunOutcome
	ToolCall         sessionRuntime.ToolCall
	Wait             sessionRuntime.WaitingRequest
	AppInstance      sessionRuntime.AppInstance
)

// ModelOperation keeps the source-pinned operation facts without embedding a
// second conversation transcript. Message identity references reconstruct the
// legacy transport request during compatibility projection.
type ModelOperation struct {
	ID                   ModelOperationID         `json:"id"`
	State                ModelOperationState      `json:"state"`
	StartedAt            time.Time                `json:"startedAt,omitzero"`
	FinishedAt           time.Time                `json:"finishedAt,omitzero"`
	Automatic            bool                     `json:"automatic,omitempty"`
	Defaults             BaseSessionConfiguration `json:"defaults"`
	HistoryMessageIDs    []MessageID              `json:"historyMessageIDs,omitempty"`
	CurrentMessageID     MessageID                `json:"currentMessageID"`
	ContinuationRevision uint64                   `json:"continuationRevision,omitempty"`
	StreamedText         string                   `json:"streamedText,omitempty"`
	StreamedThinking     string                   `json:"streamedThinking,omitempty"`
	ProtocolOutputs      []json.RawMessage        `json:"protocolOutputs,omitempty"`
	ToolCallIDs          []ToolCallID             `json:"toolCallIDs,omitempty"`
	Error                *OperationError          `json:"error,omitempty"`
	Preparation          ModelPreparation         `json:"preparation"`
	Usable               bool                     `json:"usable"`
	Usage                *inferenceSpec.Usage     `json:"usage,omitempty"`
	DebugDetails         json.RawMessage          `json:"debugDetails,omitempty"`
	DebugDetailsError    string                   `json:"debugDetailsError,omitempty"`
	Metadata             json.RawMessage          `json:"metadata,omitempty"`
	RuntimeMetadata      json.RawMessage          `json:"runtimeMetadata,omitempty"`
}

type Continuation struct {
	Revision         uint64                               `json:"revision"`
	ConsumedRevision uint64                               `json:"consumedRevision,omitempty"`
	MessageID        MessageID                            `json:"messageID,omitempty"`
	MessageCreatedAt time.Time                            `json:"messageCreatedAt,omitzero"`
	Text             string                               `json:"text,omitempty"`
	Attachments      []attachmentRuntime.AttachmentHandle `json:"attachments,omitempty"`
	AppContext       []AppContext                         `json:"appContext,omitempty"`
	Defaults         *BaseSessionConfiguration            `json:"defaults,omitempty"`
	Metadata         json.RawMessage                      `json:"metadata,omitempty"`
	UpdatedAt        time.Time                            `json:"updatedAt,omitzero"`
}

type Turn struct {
	ID                     TurnID                   `json:"id"`
	SessionID              BaseSessionID            `json:"sessionID"`
	ParentTurnID           TurnID                   `json:"parentTurnID,omitempty"`
	RootTurnID             TurnID                   `json:"rootTurnID,omitempty"`
	Revision               uint64                   `json:"revision"`
	State                  TurnState                `json:"state"`
	CreatedAt              time.Time                `json:"createdAt"`
	UpdatedAt              time.Time                `json:"updatedAt"`
	Driver                 TurnDriverState          `json:"driver"`
	Defaults               BaseSessionConfiguration `json:"defaults"`
	SkillState             TurnSkillState           `json:"skillState"`
	Controls               TurnControls             `json:"controls"`
	Limits                 TurnLimits               `json:"limits"`
	Usage                  TurnUsage                `json:"usage"`
	Continuation           Continuation             `json:"continuation"`
	ModelOperations        []ModelOperation         `json:"modelOperations,omitempty"`
	ToolCalls              []ToolCall               `json:"toolCalls,omitempty"`
	Waits                  []Wait                   `json:"waits,omitempty"`
	Apps                   []AppInstance            `json:"apps,omitempty"`
	RequestedToolCallIDs   []ToolCallID             `json:"requestedToolCallIDs,omitempty"`
	ContinuationRequested  bool                     `json:"continuationRequested,omitempty"`
	ActiveModelOperationID ModelOperationID         `json:"activeModelOperationID,omitempty"`
	Outcome                *TurnOutcome             `json:"outcome,omitempty"`
	EventSequence          uint64                   `json:"eventSequence"`
}

func cloneBaseSession(value BaseSession) BaseSession {
	return jsonutil.CloneJSONInValue(value)
}

func turnTerminal(state TurnState) bool {
	switch state {
	case TurnState(sessionRuntime.RunStateCompleted),
		TurnState(sessionRuntime.RunStateFailed),
		TurnState(sessionRuntime.RunStateCancelled):
		return true
	default:
		return false
	}
}

func validateBaseSession(
	value BaseSession,
	documentID sessionv3Runtime.SessionID,
) error {
	if err := validateStoreSessionIDText(string(value.ID)); err != nil {
		return err
	}
	if string(value.ID) != string(documentID) {
		return fmt.Errorf(
			"%w: base session document identity mismatch",
			ErrInvalidDocument,
		)
	}
	for _, turn := range value.Turns {
		if strings.TrimSpace(string(turn.ID)) == "" {
			return fmt.Errorf("%w: base turn identity is required", ErrInvalidDocument)
		}
		if turn.SessionID != "" && turn.SessionID != value.ID {
			return fmt.Errorf(
				"%w: base turn belongs to another session",
				ErrInvalidDocument,
			)
		}
	}
	return nil
}

func (s *Store) readBaseSession(id BaseSessionID) (BaseSession, error) {
	if err := validateStoreSessionIDText(string(id)); err != nil {
		return BaseSession{}, err
	}
	if err := s.lock(); err != nil {
		return BaseSession{}, err
	}
	defer s.mu.Unlock()

	document, found, err := s.readDocument(
		sessionv3Runtime.SessionID(id),
		false,
	)
	if err != nil {
		return BaseSession{}, err
	}
	if !found || document.Kind != sessionDocumentKindSession ||
		document.Base == nil {
		return BaseSession{}, ErrSessionNotFound
	}
	return cloneBaseSession(*document.Base), nil
}

func (s *Store) writeBaseDocument(
	value BaseSession,
	workflow *sessionv3Runtime.Session,
) error {
	id := sessionv3Runtime.SessionID(value.ID)
	copyValue := cloneBaseSession(value)
	document := sessionDocument{
		SchemaVersion: sessionv3Runtime.SchemaVersion,
		Kind:          sessionDocumentKindSession,
		SessionID:     id,
		Base:          &copyValue,
	}
	if workflow != nil {
		copyWorkflow := cloneSession(*workflow)
		document.Workflow = &copyWorkflow
	}
	return s.writeRawDocument(id, document)
}

func (s *Store) writeBaseIndex(value BaseSession) error {
	active := make([]string, 0)
	for _, turn := range value.Turns {
		if !turnTerminal(turn.State) {
			active = append(active, string(turn.ID))
		}
	}
	return s.writeIndexItem(SessionListItem{
		ID:            sessionv3Runtime.SessionID(value.ID),
		Revision:      sessionv3Runtime.Revision(value.Revision),
		Title:         value.Title,
		CreatedAt:     value.CreatedAt,
		UpdatedAt:     value.UpdatedAt,
		TurnCount:     len(value.Turns),
		ActiveTurnIDs: active,
	})
}
