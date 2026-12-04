package main

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
)

type SessionStoreWrapper struct {
	store          *sessionstorev3.V2Compatibility
	canonicalStore *sessionstorev3.Store
}

func InitSessionStoreWrapper(
	wrapper *SessionStoreWrapper,
	store *sessionstorev3.V2Compatibility,
) error {
	return initSessionStoreWrapper(wrapper, store, nil)
}

func InitSessionStoreWrapperWithCanonicalStore(
	wrapper *SessionStoreWrapper,
	store *sessionstorev3.V2Compatibility,
	canonicalStore *sessionstorev3.Store,
) error {
	if canonicalStore == nil {
		return errors.New("canonical session store is required")
	}
	return initSessionStoreWrapper(wrapper, store, canonicalStore)
}

func initSessionStoreWrapper(
	wrapper *SessionStoreWrapper,
	store *sessionstorev3.V2Compatibility,
	canonicalStore *sessionstorev3.Store,
) error {
	if wrapper == nil || store == nil {
		return errors.New("session store wrapper is required")
	}
	if wrapper.store != nil {
		return errors.New("session store wrapper is already initialized")
	}
	wrapper.store = store
	wrapper.canonicalStore = canonicalStore
	return nil
}

func (w *SessionStoreWrapper) ReadSession(
	sessionID basesession.SessionID,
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
	sessionID basesession.SessionID,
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
	sessionID basesession.SessionID,
	turnIDs basesession.TurnID,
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
				turnIDs,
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
	sessionID basesession.SessionID,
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

func (w *SessionStoreWrapper) basePersistence() (
	*sessionstorev3.BasePersistence,
	error,
) {
	if w == nil || w.canonicalStore == nil {
		return nil, errors.New("canonical session store is unavailable")
	}
	return w.canonicalStore.BasePersistence(), nil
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
	if w == nil {
		return
	}

	canonicalStore := w.canonicalStore
	w.store = nil
	w.canonicalStore = nil

	if canonicalStore != nil {
		_ = canonicalStore.Close()
	}
}
