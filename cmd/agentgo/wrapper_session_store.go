package main

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/sessionstore"
)

type SessionStoreWrapper struct {
	store *sessionstore.Store
}

func InitSessionStoreWrapper(
	wrapper *SessionStoreWrapper,
	store *sessionstore.Store,
) error {
	if wrapper == nil || store == nil {
		return errors.New("session store wrapper is required")
	}
	if wrapper.store != nil {
		return errors.New("session store wrapper is already initialized")
	}
	wrapper.store = store
	return nil
}

func (w *SessionStoreWrapper) ReadSession(
	sessionID basesession.SessionID,
) (basesession.Session, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (basesession.Session, error) {
			return store.ReadBaseSession(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) ReadConversation(
	sessionID basesession.SessionID,
) (basesession.ConversationProjection, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			basesession.ConversationProjection,
			error,
		) {
			return store.ReadBaseConversation(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) ListSessions(
	request sessionstore.BaseListSessionsRequest,
) (sessionstore.BaseSessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			sessionstore.BaseSessionPage,
			error,
		) {
			return store.ListBaseSessions(request)
		},
	)
}

func (w *SessionStoreWrapper) SearchSessions(
	request sessionstore.BaseSearchSessionsRequest,
) (sessionstore.BaseSessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			sessionstore.BaseSessionPage,
			error,
		) {
			return store.SearchBaseSessions(context.Background(), request)
		},
	)
}

func (w *SessionStoreWrapper) ReadTurn(
	sessionID basesession.SessionID,
	turnID basesession.TurnID,
) (basesession.TurnSnapshot, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			basesession.TurnSnapshot,
			error,
		) {
			return store.ReadBaseTurnSnapshot(sessionID, turnID)
		},
	)
}

func (w *SessionStoreWrapper) ListTurns(
	request sessionstore.BaseListTurnsRequest,
) ([]basesession.TurnListItem, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			[]basesession.TurnListItem,
			error,
		) {
			return store.ListBaseTurns(request)
		},
	)
}

func (w *SessionStoreWrapper) ExportSession(
	sessionID basesession.SessionID,
) (basesession.Session, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (basesession.Session, error) {
			return store.ExportBaseSession(sessionID)
		},
	)
}

// ReadWorkflowSession exposes the canonical composed Store document without
// adding a SessionStore dependency to agentruntime setup.
func (w *SessionStoreWrapper) ReadWorkflowSession(
	sessionID basesession.SessionID,
) (workflowsessionRuntime.Session, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			workflowsessionRuntime.Session,
			error,
		) {
			return store.ReadSession(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) ReadWorkflow(
	sessionID basesession.SessionID,
) (workflowsessionRuntime.WorkflowProjection, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			workflowsessionRuntime.WorkflowProjection,
			error,
		) {
			return store.ReadWorkflow(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) ReadWorkflowExecution(
	sessionID basesession.SessionID,
	executionID workflowsessionRuntime.ExecutionID,
) (workflowsessionRuntime.Execution, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			workflowsessionRuntime.Execution,
			error,
		) {
			return store.ReadExecution(sessionID, executionID)
		},
	)
}

func (w *SessionStoreWrapper) ListWorkflowExecutions(
	request sessionstore.ListExecutionsRequest,
) ([]sessionstore.ExecutionListItem, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			[]sessionstore.ExecutionListItem,
			error,
		) {
			return store.ListExecutions(request)
		},
	)
}

func (w *SessionStoreWrapper) ListWorkflowSessions(
	request sessionstore.ListSessionsRequest,
) (sessionstore.SessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			sessionstore.SessionPage,
			error,
		) {
			return store.ListSessions(request)
		},
	)
}

func (w *SessionStoreWrapper) SearchWorkflowSessions(
	request sessionstore.SearchSessionsRequest,
) (sessionstore.SessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			sessionstore.SessionPage,
			error,
		) {
			return store.SearchSessions(context.Background(), request)
		},
	)
}

func (w *SessionStoreWrapper) ExportSemanticSession(
	sessionID basesession.SessionID,
) (sessionstore.SemanticSessionExport, error) {
	return withSessionStore(
		w,
		func(store *sessionstore.Store) (
			sessionstore.SemanticSessionExport,
			error,
		) {
			return store.ExportSemanticSession(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) basePersistence() (
	*sessionstore.BasePersistence,
	error,
) {
	if w == nil || w.store == nil {
		return nil, errors.New("canonical session store is unavailable")
	}
	return w.store.BasePersistence(), nil
}

func withSessionStore[T any](
	wrapper *SessionStoreWrapper,
	callback func(*sessionstore.Store) (T, error),
) (T, error) {
	return withRecoveryResp(func() (T, error) {
		if wrapper == nil || wrapper.store == nil {
			var zero T
			return zero, sessionstore.ErrStoreClosed
		}
		return callback(wrapper.store)
	})
}

func (w *SessionStoreWrapper) close() {
	if w == nil {
		return
	}

	store := w.store
	w.store = nil

	if store != nil {
		_ = store.Close()
	}
}
