package main

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
)

type SessionStoreWrapper struct {
	store *sessionstorev3.Store
}

func InitSessionStoreWrapper(
	wrapper *SessionStoreWrapper,
	store *sessionstorev3.Store,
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
		func(store *sessionstorev3.Store) (basesession.Session, error) {
			return store.ReadBaseSession(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) ReadConversation(
	sessionID basesession.SessionID,
) (basesession.ConversationProjection, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.Store) (
			basesession.ConversationProjection,
			error,
		) {
			return store.ReadBaseConversation(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) ListSessions(
	request sessionstorev3.BaseListSessionsRequest,
) (sessionstorev3.BaseSessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.Store) (
			sessionstorev3.BaseSessionPage,
			error,
		) {
			return store.ListBaseSessions(request)
		},
	)
}

func (w *SessionStoreWrapper) SearchSessions(
	request sessionstorev3.BaseSearchSessionsRequest,
) (sessionstorev3.BaseSessionPage, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.Store) (
			sessionstorev3.BaseSessionPage,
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
		func(store *sessionstorev3.Store) (
			basesession.TurnSnapshot,
			error,
		) {
			return store.ReadBaseTurnSnapshot(sessionID, turnID)
		},
	)
}

func (w *SessionStoreWrapper) ListTurns(
	request sessionstorev3.BaseListTurnsRequest,
) ([]basesession.TurnListItem, error) {
	return withSessionStore(
		w,
		func(store *sessionstorev3.Store) (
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
		func(store *sessionstorev3.Store) (basesession.Session, error) {
			return store.ExportBaseSession(sessionID)
		},
	)
}

func (w *SessionStoreWrapper) basePersistence() (
	*sessionstorev3.BasePersistence,
	error,
) {
	if w == nil || w.store == nil {
		return nil, errors.New("canonical session store is unavailable")
	}
	return w.store.BasePersistence(), nil
}

func withSessionStore[T any](
	wrapper *SessionStoreWrapper,
	callback func(*sessionstorev3.Store) (T, error),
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

	store := w.store
	w.store = nil

	if store != nil {
		_ = store.Close()
	}
}
