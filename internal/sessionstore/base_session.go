package sessionstore

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func cloneBaseSession(value basesession.Session) basesession.Session {
	return basesession.CloneSession(value)
}

func validateBaseSession(
	value basesession.Session,
	documentID basesession.SessionID,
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

func (s *Store) ReadBaseSession(id basesession.SessionID) (basesession.Session, error) {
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

func (s *Store) ReadBaseConversation(
	id basesession.SessionID,
) (basesession.ConversationProjection, error) {
	session, err := s.ReadBaseSession(id)
	if err != nil {
		return basesession.ConversationProjection{}, err
	}
	return basesession.BuildConversationProjection(session), nil
}

func (s *Store) ReadBaseSessionSnapshot(
	id basesession.SessionID,
) (basesession.SessionSnapshot, error) {
	session, err := s.ReadBaseSession(id)
	if err != nil {
		return basesession.SessionSnapshot{}, err
	}
	return basesession.BuildSessionSnapshot(session), nil
}

func (s *Store) ReadBaseTurnSnapshot(
	sessionID basesession.SessionID,
	turnID basesession.TurnID,
) (basesession.TurnSnapshot, error) {
	session, err := s.ReadBaseSession(sessionID)
	if err != nil {
		return basesession.TurnSnapshot{}, err
	}
	return basesession.BuildTurnSnapshot(session, turnID)
}

func (s *Store) ListBaseTurns(
	request BaseListTurnsRequest,
) ([]basesession.TurnListItem, error) {
	session, err := s.ReadBaseSession(request.SessionID)
	if err != nil {
		return nil, err
	}

	items := make([]basesession.TurnListItem, 0, len(session.Turns))
	for _, turn := range session.Turns {
		if request.ActiveOnly && turn.State.Terminal() {
			continue
		}
		items = append(items, basesession.BuildTurnListItem(turn))
	}
	sort.Slice(items, func(left, right int) bool {
		if !items[left].UpdatedAt.Equal(items[right].UpdatedAt) {
			return items[left].UpdatedAt.After(items[right].UpdatedAt)
		}
		return items[left].ID > items[right].ID
	})
	if request.Limit > 0 && len(items) > request.Limit {
		items = items[:request.Limit]
	}
	return items, nil
}

func (s *Store) ListBaseSessions(
	request BaseListSessionsRequest,
) (BaseSessionPage, error) {
	page, err := s.ListSessions(ListSessionsRequest(request))
	if err != nil {
		return BaseSessionPage{}, err
	}

	items := make([]basesession.SessionListItem, 0, len(page.Items))
	for _, indexed := range page.Items {
		session, readErr := s.ReadBaseSession(indexed.ID)
		if errors.Is(readErr, ErrSessionNotFound) {
			continue
		}
		if readErr != nil {
			return BaseSessionPage{}, readErr
		}
		items = append(items, basesession.BuildSessionListItem(session))
	}
	return BaseSessionPage{
		Items:         items,
		NextPageToken: page.NextPageToken,
	}, nil
}

func (s *Store) SearchBaseSessions(
	ctx context.Context,
	request BaseSearchSessionsRequest,
) (BaseSessionPage, error) {
	page, err := s.SearchSessions(ctx, SearchSessionsRequest(request))
	if err != nil {
		return BaseSessionPage{}, err
	}

	items := make([]basesession.SessionListItem, 0, len(page.Items))
	for _, indexed := range page.Items {
		session, readErr := s.ReadBaseSession(indexed.ID)
		if errors.Is(readErr, ErrSessionNotFound) {
			continue
		}
		if readErr != nil {
			return BaseSessionPage{}, readErr
		}
		items = append(items, basesession.BuildSessionListItem(session))
	}
	return BaseSessionPage{
		Items:         items,
		NextPageToken: page.NextPageToken,
	}, nil
}

func (s *Store) ExportBaseSession(
	id basesession.SessionID,
) (basesession.Session, error) {
	return s.ReadBaseSession(id)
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
		return ErrSessionRetired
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
		markBaseReceiptDerivedIndexPending(
			&incoming,
			view.CommandIDs,
		)
		if persistErr := store.writeBaseDocument(incoming, workflow); persistErr != nil {
			return errors.Join(
				&DerivedIndexError{Cause: err},
				persistErr,
			)
		}
		return &DerivedIndexError{Cause: err}
	}
	return nil
}

func markBaseReceiptDerivedIndexPending(
	session *basesession.Session,
	commandIDs []basesession.CommandID,
) {
	if session == nil || len(commandIDs) == 0 {
		return
	}
	wanted := make(map[basesession.CommandID]struct{}, len(commandIDs))
	for _, id := range commandIDs {
		wanted[id] = struct{}{}
	}
	for index := range session.Commands {
		if _, found := wanted[session.Commands[index].ID]; !found {
			continue
		}
		session.Commands[index].Receipt.Committed = true
		session.Commands[index].Receipt.DerivedIndexPending = true
	}
}

func (p *BasePersistence) HandleSessionDeleted(
	_ context.Context,
	id basesession.SessionID,
) error {
	return p.HandleBaseSessionTombstone(
		context.Background(),
		basesession.SessionTombstone{
			SessionID: id,
			DeletedAt: time.Now().UTC(),
		},
	)
}

func (p *BasePersistence) HandleBaseSessionTombstone(
	_ context.Context,
	tombstone basesession.SessionTombstone,
) error {
	store, err := p.requireStore()
	if err != nil {
		return err
	}
	if err := tombstone.Validate(); err != nil {
		return err
	}
	if err := store.lock(); err != nil {
		return err
	}
	defer store.mu.Unlock()

	current, found, err := store.readDocument(tombstone.SessionID, false)
	if err != nil {
		return err
	}

	deletedAt := tombstone.DeletedAt.UTC()
	baseCommands := cloneBaseTombstoneCommands(tombstone.Commands)
	if found && current.Kind == sessionDocumentKindDeleted {
		if current.DeletedAt != nil && !current.DeletedAt.IsZero() {
			deletedAt = current.DeletedAt.UTC()
		}
		baseCommands, err = mergeBaseTombstoneCommands(
			current.BaseCommands,
			baseCommands,
		)
		if err != nil {
			return err
		}
	}

	document := sessionDocument{
		SchemaVersion: workflowsessionRuntime.SchemaVersion,
		Kind:          sessionDocumentKindDeleted,
		SessionID:     tombstone.SessionID,
		DeletedAt:     &deletedAt,
		BaseCommands:  baseCommands,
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

	switch restorer := restorer.(type) {
	case basesession.SessionTombstoneRestorer:
		for _, document := range documents {
			if document.Kind != sessionDocumentKindDeleted {
				continue
			}
			if err := restorer.RestoreBaseSessionTombstone(
				ctx,
				basesession.SessionTombstone{
					SessionID: document.SessionID,
					DeletedAt: document.DeletedAt.UTC(),
					Commands:  cloneBaseTombstoneCommands(document.BaseCommands),
				},
			); err != nil {
				return err
			}
		}

	case basesession.RetiredSessionRestorer:
		for _, document := range documents {
			if document.Kind != sessionDocumentKindDeleted {
				continue
			}
			if err := restorer.RestoreRetiredSession(ctx, document.SessionID); err != nil {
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

func cloneBaseTombstoneCommands(
	values []basesession.CommandRecord,
) []basesession.CommandRecord {
	if len(values) == 0 {
		return nil
	}
	return jsonutil.CloneJSONInValue(values)
}

func mergeBaseTombstoneCommands(
	existing []basesession.CommandRecord,
	incoming []basesession.CommandRecord,
) ([]basesession.CommandRecord, error) {
	output := cloneBaseTombstoneCommands(existing)
	index := make(map[basesession.CommandID]int, len(output))
	for position := range output {
		index[output[position].ID] = position
	}

	for _, record := range incoming {
		position, found := index[record.ID]
		if !found {
			index[record.ID] = len(output)
			output = append(
				output,
				jsonutil.CloneJSONInValue(record),
			)
			continue
		}
		if output[position].Fingerprint != record.Fingerprint {
			return nil, fmt.Errorf(
				"%w: deleted base session command %q has conflicting payloads",
				ErrInvalidDocument,
				record.ID,
			)
		}
		if record.RecordedAt.After(output[position].RecordedAt) {
			output[position] = jsonutil.CloneJSONInValue(record)
		}
	}
	return output, nil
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
