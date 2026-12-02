package sessionstorev3

import (
	"context"
	"errors"
	"time"

	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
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

	if err := store.lock(); err != nil {
		return err
	}
	defer store.mu.Unlock()

	current, currentFound, err := store.readDocument(
		workflowsessionRuntime.SessionID(id),
		false,
	)
	if err != nil {
		return err
	}
	if currentFound && current.Kind == sessionDocumentKindDeleted {
		return nil
	}

	var previous *BaseSession
	var workflow *workflowsessionRuntime.Session
	if currentFound {
		if current.Workflow != nil {
			value := cloneSession(*current.Workflow)
			workflow = &value
		}
		if current.Base != nil {
			value := cloneBaseSession(*current.Base)
			previous = &value
		}
	}

	incoming, err := store.baseSessionFromV2Checkpoint(
		ctx,
		view,
		nil,
	)
	if err != nil {
		return err
	}
	if previous != nil {
		incoming = mergeBaseSessions(
			*previous,
			incoming,
			view.Session.RunIDs,
		)
	}

	if err := store.writeBaseDocument(incoming, workflow); err != nil {
		return err
	}
	if err := store.writeIndexItem(sessionListItemForDocument(
		&incoming,
		workflow,
	)); err != nil {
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
		SchemaVersion: workflowsessionRuntime.SchemaVersion,
		Kind:          sessionDocumentKindDeleted,
		SessionID:     workflowsessionRuntime.SessionID(id),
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
