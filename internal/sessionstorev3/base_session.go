package sessionstorev3

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

func cloneBaseSession(value basesession.Session) basesession.Session {
	return basesession.CloneSession(value)
}

func validateBaseSession(
	value basesession.Session,
	documentID workflowsessionRuntime.SessionID,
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
	if err := value.Validate(); err != nil {
		return fmt.Errorf("%w: %w", ErrInvalidDocument, err)
	}
	return nil
}

func (s *Store) readBaseSession(id basesession.SessionID) (basesession.Session, error) {
	if err := validateStoreSessionIDText(string(id)); err != nil {
		return basesession.Session{}, err
	}
	if err := s.lock(); err != nil {
		return basesession.Session{}, err
	}
	defer s.mu.Unlock()

	document, found, err := s.readDocument(
		id,
		false,
	)
	if err != nil {
		return basesession.Session{}, err
	}
	if !found || document.Kind != sessionDocumentKindSession || document.Base == nil {
		return basesession.Session{}, ErrSessionNotFound
	}
	return cloneBaseSession(*document.Base), nil
}

// writeBaseDocument composes a BaseSession checkpoint with any existing
// optional Workflow extension state in the one canonical document.
func (s *Store) writeBaseDocument(
	value basesession.Session,
	workflow *workflowsessionRuntime.State,
) error {
	id := value.ID
	copyValue := cloneBaseSession(value)
	document := sessionDocument{
		SchemaVersion: workflowsessionRuntime.SchemaVersion,
		Kind:          sessionDocumentKindSession,
		SessionID:     id,
		Base:          &copyValue,
	}
	if workflow != nil {
		copyWorkflow := cloneWorkflowState(*workflow)
		document.Workflow = &copyWorkflow
	}
	return s.writeRawDocument(id, document)
}

// BasePersistence implements basesession checkpoint, deletion, and recovery
// ports over the canonical Store document without duplicating storage.
type BasePersistence struct {
	store *Store
}

func (s *Store) BasePersistence() *BasePersistence {
	if s == nil {
		return nil
	}
	return &BasePersistence{store: s}
}

func (p *BasePersistence) HandleCheckpoint(
	_ context.Context,
	view basesession.CheckpointView,
) error {
	store, err := p.requireStore()
	if err != nil {
		return err
	}
	if err := validateStoreSessionIDText(string(view.Session.ID)); err != nil {
		return err
	}
	if err := view.Session.Validate(); err != nil {
		return fmt.Errorf("%w: %w", ErrInvalidDocument, err)
	}

	if err := store.lock(); err != nil {
		return err
	}
	defer store.mu.Unlock()

	id := view.Session.ID
	current, found, err := store.readDocument(id, false)
	if err != nil {
		return err
	}
	if found && current.Kind == sessionDocumentKindDeleted {
		return nil
	}

	var previous *basesession.Session
	var workflow *workflowsessionRuntime.State
	if found {
		if current.Workflow != nil {
			value := cloneWorkflowState(*current.Workflow)
			workflow = &value
		}
		if current.Base != nil {
			value := cloneBaseSession(*current.Base)
			previous = &value
		}
	}

	incoming := cloneBaseSession(view.Session)
	if view.Turn != nil {
		incoming.Turns = mergeBaseTurns(incoming.Turns, []basesession.Turn{basesession.CloneTurn(*view.Turn)})
	}
	if previous != nil {
		incoming = mergeBaseSessions(*previous, incoming)
	}

	if err := store.writeBaseDocument(incoming, workflow); err != nil {
		return err
	}
	if err := store.writeIndexItem(sessionListItemForDocument(
		incoming.ID,
		&incoming,
		workflow,
	)); err != nil {
		store.scheduleDerivedRepairLocked()
		return &DerivedIndexError{Cause: err}
	}
	return nil
}

func (p *BasePersistence) HandleSessionDeleted(
	_ context.Context,
	id basesession.SessionID,
) error {
	store, err := p.requireStore()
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
		SessionID:     id,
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

func (p *BasePersistence) Restore(
	ctx context.Context,
	restorer basesession.RuntimeRestorer,
) error {
	store, err := p.requireStore()
	if err != nil {
		return err
	}
	if restorer == nil {
		return errors.New("base session runtime restorer is required")
	}
	if err := store.lock(); err != nil {
		return err
	}
	documents, err := store.allDocuments()
	store.mu.Unlock()
	if err != nil {
		return err
	}

	if retired, supported := restorer.(basesession.RetiredSessionRestorer); supported {
		for _, document := range documents {
			if document.Kind != sessionDocumentKindDeleted {
				continue
			}
			if err := retired.RestoreRetiredSession(
				ctx,
				document.SessionID,
			); err != nil {
				return err
			}
		}
	}

	for _, document := range documents {
		if document.Kind != sessionDocumentKindSession || document.Base == nil {
			continue
		}
		if err := restorer.RestoreSession(ctx, cloneBaseSession(*document.Base)); err != nil {
			return fmt.Errorf("restore base session %q: %w", document.SessionID, err)
		}
	}
	return nil
}

func (p *BasePersistence) requireStore() (*Store, error) {
	if p == nil || p.store == nil {
		return nil, ErrStoreClosed
	}
	return p.store, nil
}

func mergeBaseSessions(
	current basesession.Session,
	incoming basesession.Session,
) basesession.Session {
	if baseSessionCheckpointNewer(current, incoming) {
		incoming = cloneBaseSession(current)
	}
	incoming.Turns = mergeBaseTurns(current.Turns, incoming.Turns)
	return incoming
}

func baseSessionCheckpointNewer(
	current basesession.Session,
	incoming basesession.Session,
) bool {
	if current.Revision != incoming.Revision {
		return current.Revision > incoming.Revision
	}
	return current.UpdatedAt.After(incoming.UpdatedAt)
}

func baseTurnCheckpointNewer(current, incoming basesession.Turn) bool {
	if current.Revision != incoming.Revision {
		return current.Revision > incoming.Revision
	}
	return current.UpdatedAt.After(incoming.UpdatedAt)
}

func mergeBaseTurns(
	existing []basesession.Turn,
	incoming []basesession.Turn,
) []basesession.Turn {
	byID := make(map[basesession.TurnID]basesession.Turn, len(existing)+len(incoming))
	for _, turn := range existing {
		byID[turn.ID] = turn
	}
	for _, turn := range incoming {
		current, found := byID[turn.ID]
		if !found || !baseTurnCheckpointNewer(current, turn) {
			byID[turn.ID] = turn
		}
	}

	output := make([]basesession.Turn, 0, len(byID))
	used := make(map[basesession.TurnID]struct{}, len(byID))
	appendTurn := func(id basesession.TurnID) {
		if _, found := used[id]; found {
			return
		}
		turn, found := byID[id]
		if !found {
			return
		}
		used[id] = struct{}{}
		output = append(output, turn)
	}
	for _, turn := range existing {
		appendTurn(turn.ID)
	}
	for _, turn := range incoming {
		appendTurn(turn.ID)
	}
	return output
}
