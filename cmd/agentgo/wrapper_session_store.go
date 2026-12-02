package main

import (
	"context"
	"errors"

	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
)

type SessionStoreWrapper struct {
	store *sessionstorev3.V2Compatibility
}

func InitSessionStoreWrapper(
	wrapper *SessionStoreWrapper,
	store *sessionstorev3.V2Compatibility,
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
	sessionID sessionRuntime.SessionID,
	forceFetch bool,
) (sessionRuntime.Session, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.V2Compatibility) (sessionRuntime.Session, error) {
			return store.ReadSession(
				context.Background(),
				sessionID,
				forceFetch,
			)
		},
	)
}

func (w *SessionStoreWrapper) ReadSessionConversation(
	sessionID sessionRuntime.SessionID,
	forceFetch bool,
) (sessionstorev3.V2ConversationProjection, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.V2Compatibility) (
			sessionstorev3.V2ConversationProjection,
			error,
		) {
			return store.ReadConversation(
				context.Background(),
				sessionID,
				forceFetch,
			)
		},
	)
}

func (w *SessionStoreWrapper) ListSessions(
	request sessionstorev3.V2ListSessionsRequest,
) (sessionstorev3.V2SessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.V2Compatibility) (sessionstorev3.V2SessionPage, error) {
			return store.ListSessions(context.Background(), request)
		},
	)
}

func (w *SessionStoreWrapper) SearchSessions(
	request sessionstorev3.V2SearchSessionsRequest,
) (sessionstorev3.V2SessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.V2Compatibility) (sessionstorev3.V2SessionPage, error) {
			return store.SearchSessions(context.Background(), request)
		},
	)
}

func (w *SessionStoreWrapper) ReadSessionRun(
	sessionID sessionRuntime.SessionID,
	runID sessionRuntime.RunID,
	forceFetch bool,
) (sessionRuntime.RunSnapshot, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.V2Compatibility) (
			sessionRuntime.RunSnapshot,
			error,
		) {
			return store.ReadRun(
				context.Background(),
				sessionID,
				runID,
				forceFetch,
			)
		},
	)
}

func (w *SessionStoreWrapper) ListSessionRuns(
	request sessionstorev3.V2ListSessionRunsRequest,
) ([]sessionstorev3.V2RunListItem, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.V2Compatibility) ([]sessionstorev3.V2RunListItem, error) {
			return store.ListSessionRuns(context.Background(), request)
		},
	)
}

// ExportSession returns the Session-store-owned semantic export. It is a read
// operation only; frontend callers cannot mutate transcript or execution data
// through this wrapper.
func (w *SessionStoreWrapper) ExportSession(
	sessionID sessionRuntime.SessionID,
) (string, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.V2Compatibility) (string, error) {
			raw, err := store.ExportSession(
				context.Background(),
				sessionID,
			)
			if err != nil {
				return "", err
			}
			return string(raw), nil
		},
	)
}

func withSessionStore[T any](
	wrapper *SessionStoreWrapper,
	callback func(*sessionstorev3.V2Compatibility) (T, error),
) (T, error) {
	return withRecoveryResp(func() (T, error) {
		if wrapper == nil || wrapper.store == nil {
			var zero T
			return zero, sessionstorev3.ErrStoreClosed
		}
		return callback(wrapper.store)
	})
}

func (w *SessionStoreWrapper) close() {
	if w == nil || w.store == nil {
		return
	}
	w.store = nil
}
