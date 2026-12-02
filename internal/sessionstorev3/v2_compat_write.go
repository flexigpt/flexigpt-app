package sessionstorev3

import (
	"context"
	"errors"
	"time"

	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	sessionv3Runtime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/sessionv3"
)

func (c *V2Compatibility) HandleCheckpoint(
	ctx context.Context,
	view sessionRuntime.RuntimeCheckpointView,
) error {
	store, err := c.requireStore()
	if err != nil {
		return err
	}
	id := BaseSessionID(view.Session.ID)
	if err := validateStoreSessionIDText(string(id)); err != nil {
		return err
	}

	previous, found, deleted, err := c.baseSnapshot(id)
	if err != nil {
		return err
	}
	if deleted {
		return nil
	}
	var previousValue *BaseSession
	if found {
		previousValue = &previous
	}

	incoming, err := store.baseSessionFromV2Checkpoint(
		ctx,
		view,
		previousValue,
	)
	if err != nil {
		return err
	}

	if err := store.lock(); err != nil {
		return err
	}
	defer store.mu.Unlock()

	current, currentFound, err := store.readDocument(
		sessionv3Runtime.SessionID(id),
		false,
	)
	if err != nil {
		return err
	}
	if currentFound && current.Kind == sessionDocumentKindDeleted {
		return nil
	}

	var workflow *sessionv3Runtime.Session
	if currentFound {
		workflow = current.Workflow
		if current.Base != nil {
			incoming = mergeBaseSessions(*current.Base, incoming)
		}
	}
	if err := store.writeBaseDocument(incoming, workflow); err != nil {
		return err
	}
	if err := store.writeBaseIndex(incoming); err != nil {
		store.scheduleDerivedRepairLocked()
		return &DerivedIndexError{Cause: err}
	}
	return nil
}

func (c *V2Compatibility) HandleSessionDeleted(
	_ context.Context,
	id sessionRuntime.SessionID,
) error {
	store, err := c.requireStore()
	if err != nil {
		return err
	}
	if err := validateStoreSessionIDText(string(id)); err != nil {
		return err
	}
	if err := store.lock(); err != nil {
		return err
	}
	defer store.mu.Unlock()

	deletedAt := time.Now().UTC()
	document := sessionDocument{
		SchemaVersion: sessionv3Runtime.SchemaVersion,
		Kind:          sessionDocumentKindDeleted,
		SessionID:     sessionv3Runtime.SessionID(id),
		DeletedAt:     &deletedAt,
	}
	if err := store.writeRawDocument(document.SessionID, document); err != nil {
		return err
	}
	if err := store.deleteIndex(document.SessionID); err != nil {
		store.scheduleDerivedRepairLocked()
		return &DerivedIndexError{Cause: err}
	}
	return nil
}

func (c *V2Compatibility) Restore(
	ctx context.Context,
	restorer sessionRuntime.RuntimeRestorer,
) error {
	store, err := c.requireStore()
	if err != nil {
		return err
	}
	if restorer == nil {
		return errors.New("session runtime restorer is required")
	}
	if err := store.lock(); err != nil {
		return err
	}
	documents, err := store.allDocuments()
	store.mu.Unlock()
	if err != nil {
		return err
	}

	if retired, supported := restorer.(sessionRuntime.RetiredSessionRestorer); supported {
		for _, document := range documents {
			if document.Kind != sessionDocumentKindDeleted {
				continue
			}
			if err := retired.RestoreRetiredSession(
				ctx,
				sessionRuntime.SessionID(document.SessionID),
			); err != nil {
				return err
			}
		}
	}

	for _, document := range documents {
		if document.Kind != sessionDocumentKindSession || document.Base == nil {
			continue
		}
		session, err := projectV2Session(ctx, store, *document.Base)
		if err != nil {
			return err
		}
		if err := restorer.RestoreSession(ctx, session); err != nil {
			return err
		}
	}
	for _, document := range documents {
		if document.Kind != sessionDocumentKindSession || document.Base == nil {
			continue
		}
		for _, turn := range document.Base.Turns {
			run, err := projectV2Turn(ctx, store, *document.Base, turn)
			if err != nil {
				return err
			}
			if err := restorer.RestoreRun(ctx, run); err != nil {
				return err
			}
		}
	}
	return nil
}

func (c *V2Compatibility) baseSnapshot(
	id BaseSessionID,
) (prev BaseSession, found, deleted bool, err error) {
	store, err := c.requireStore()
	if err != nil {
		return BaseSession{}, false, false, err
	}
	if err := store.lock(); err != nil {
		return BaseSession{}, false, false, err
	}
	defer store.mu.Unlock()

	document, found, err := store.readDocument(
		sessionv3Runtime.SessionID(id),
		false,
	)
	if err != nil || !found {
		return BaseSession{}, false, false, err
	}
	if document.Kind == sessionDocumentKindDeleted {
		return BaseSession{}, false, true, nil
	}
	if document.Base == nil {
		return BaseSession{}, false, false, nil
	}
	return cloneBaseSession(*document.Base), true, false, nil
}
