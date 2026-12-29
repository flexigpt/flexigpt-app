package sessionstore

import (
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

// DerivedIndexError reports a failure after the authoritative Session document
// was committed. Runtime must not redispatch an already durable mutation, but
// callers can surface and repair the derived read model separately.
type DerivedIndexError struct {
	Cause error
}

func (e *DerivedIndexError) Error() string {
	return "session store derived index update failed: " + e.Cause.Error()
}

func (e *DerivedIndexError) Unwrap() error           { return e.Cause }
func (*DerivedIndexError) CheckpointCommitted() bool { return true }
func (*DerivedIndexError) DerivedIndexPending() bool { return true }

type ListSessionsRequest struct {
	Owner     basesession.SessionOwner `json:"owner,omitempty"`
	PageSize  int                      `json:"pageSize,omitempty"`
	PageToken string                   `json:"pageToken,omitempty"`
}

type SearchSessionsRequest struct {
	Owner     basesession.SessionOwner `json:"owner,omitempty"`
	Query     string                   `json:"query"`
	PageSize  int                      `json:"pageSize,omitempty"`
	PageToken string                   `json:"pageToken,omitempty"`
}

// BaseListSessionsRequest reads canonical BaseSession aggregates. Workflow
// execution projections use ListSessionsRequest instead.
type BaseListSessionsRequest struct {
	Owner     basesession.SessionOwner `json:"owner,omitempty"`
	PageSize  int                      `json:"pageSize,omitempty"`
	PageToken string                   `json:"pageToken,omitempty"`
}

type BaseSearchSessionsRequest struct {
	Owner     basesession.SessionOwner `json:"owner,omitempty"`
	Query     string                   `json:"query"`
	PageSize  int                      `json:"pageSize,omitempty"`
	PageToken string                   `json:"pageToken,omitempty"`
}

type BaseSessionPage struct {
	Items         []basesession.SessionListItem `json:"items"`
	NextPageToken string                        `json:"nextPageToken,omitempty"`
}

type BaseListTurnsRequest struct {
	SessionID  basesession.SessionID `json:"sessionID"`
	ActiveOnly bool                  `json:"activeOnly,omitempty"`
	Limit      int                   `json:"limit,omitempty"`
}

type SessionListItem struct {
	ID                 basesession.SessionID                `json:"id"`
	Revision           basesession.Revision                 `json:"revision"`
	WorkflowRevision   basesession.Revision                 `json:"workflowRevision,omitempty"`
	Title              string                               `json:"title,omitempty"`
	Owner              basesession.SessionOwner             `json:"owner,omitempty"`
	CreatedAt          time.Time                            `json:"createdAt"`
	UpdatedAt          time.Time                            `json:"updatedAt"`
	WorkflowUpdatedAt  time.Time                            `json:"workflowUpdatedAt"`
	ExecutionCount     int                                  `json:"executionCount"`
	ActiveExecutionIDs []workflowsessionRuntime.ExecutionID `json:"activeExecutionIDs,omitempty"`
	TurnCount          int                                  `json:"turnCount,omitempty"`
	ActiveTurnIDs      []string                             `json:"activeTurnIDs,omitempty"`
}

type SessionPage struct {
	Items         []SessionListItem `json:"items"`
	NextPageToken string            `json:"nextPageToken,omitempty"`
}

// SemanticSessionExport is the in-memory document shape serialized by
// Store.ExportSemanticSession to jsonutil.JSONRawString. It contains no live
// Runtime maps, private bindings, clients, callbacks, Artifact Store handles,
// or state.
type SemanticSessionExport struct {
	Base     basesession.Session           `json:"base"`
	Workflow *workflowsessionRuntime.State `json:"workflow,omitempty"`
}

type ListExecutionsRequest struct {
	SessionID  basesession.SessionID `json:"sessionID"`
	ActiveOnly bool                  `json:"activeOnly,omitempty"`
	Limit      int                   `json:"limit,omitempty"`
}

type ExecutionListItem struct {
	ID        workflowsessionRuntime.ExecutionID       `json:"id"`
	Revision  basesession.Revision                     `json:"revision"`
	State     workflowsessionRuntime.ExecutionState    `json:"state"`
	CreatedAt time.Time                                `json:"createdAt"`
	UpdatedAt time.Time                                `json:"updatedAt"`
	Outcome   *workflowsessionRuntime.ExecutionOutcome `json:"outcome,omitempty"`
	WaitCount int                                      `json:"waitCount"`
}

type sessionDocumentKind string

const (
	sessionDocumentKindSession sessionDocumentKind = "session"
	sessionDocumentKindDeleted sessionDocumentKind = "deleted"
)

type sessionDocument struct {
	SchemaVersion string                        `json:"schemaVersion"`
	Kind          sessionDocumentKind           `json:"kind"`
	SessionID     basesession.SessionID         `json:"sessionID"`
	Base          *basesession.Session          `json:"base,omitempty"`
	Workflow      *workflowsessionRuntime.State `json:"workflow,omitempty"`
	DeletedAt     *time.Time                    `json:"deletedAt,omitempty"`
	BaseCommands  []basesession.CommandRecord   `json:"baseCommands,omitempty"`
}

type sessionIndexRecord struct {
	SchemaVersion string          `json:"schemaVersion"`
	Item          SessionListItem `json:"item"`
}
