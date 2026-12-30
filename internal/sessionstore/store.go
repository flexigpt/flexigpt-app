package sessionstore

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/mapstore-go"
	"github.com/flexigpt/mapstore-go/dirpartition"
	"github.com/flexigpt/mapstore-go/ftsengine"
	"github.com/flexigpt/mapstore-go/jsonencdec"
	"github.com/flexigpt/mapstore-go/uuidv7filename"
)

const (
	documentDirectory        = "documents"
	indexDirectory           = "index"
	ftsDirectory             = "fts"
	documentExtension        = ".session.json"
	indexExtension           = ".session-index.json"
	defaultPageSize          = 24
	maxPageSize              = 256
	maximumDocumentBytes     = 128 << 20
	sessionFTSDatabaseFile   = "workflowsessions_v2.fts.sqlite"
	sessionFTSTable          = "workflowsessions_v2"
	sessionFTSFieldTitle     = "title"
	sessionFTSFieldUser      = "user"
	sessionFTSFieldAssistant = "assistant"
	sessionFTSFieldAction    = "action"
	sessionFTSFieldOwner     = "owner"
	sessionFTSFieldMTime     = "mtime"
)

var (
	ErrStoreClosed       = errors.New("session store is closed")
	ErrSessionNotFound   = errors.New("session store session not found")
	ErrExecutionNotFound = errors.New("session store execution not found")
	ErrRunNotFound       = errors.New("session store run not found")
	ErrFTSDisabled       = errors.New("session store full-text search is disabled")
	ErrUnsupportedStore  = errors.New("unsupported session store document")
	ErrSessionRetired    = errors.New("session id was durably deleted")
	ErrInvalidDocument   = errors.New("invalid session store document")
)

type Store struct {
	mu                           sync.Mutex
	baseDir                      string
	closed                       bool
	documents                    *mapstore.MapDirectoryStore
	index                        *mapstore.MapDirectoryStore
	attachments                  *mapstore.MapDirectoryStore
	attachmentSnapshotCache      map[string]attachmentSnapshotCacheEntry
	attachmentSnapshotCacheBytes int
	attachmentSnapshotCacheTick  uint64
	fts                          *ftsengine.Engine
	ftsMu                        sync.RWMutex
	maintenanceCancel            context.CancelFunc
	maintenanceWG                sync.WaitGroup
	repairPending                bool
}

func New(baseDir string) (*Store, error) {
	if strings.TrimSpace(baseDir) == "" {
		return nil, errors.New("session store directory is required")
	}
	s := &Store{
		baseDir:                 filepath.Clean(baseDir),
		attachmentSnapshotCache: make(map[string]attachmentSnapshotCacheEntry),
	}
	for _, dir := range []string{
		documentDirectory,
		indexDirectory,
		ftsDirectory,
		attachmentDirectory,
	} {
		if err := os.MkdirAll(filepath.Join(s.baseDir, dir), 0o700); err != nil {
			return nil, err
		}
	}
	engine, err := ftsengine.NewEngine(
		ftsengine.Config{
			BaseDir:    s.baseDir,
			DBFileName: sessionFTSDatabaseFile,
			Table:      sessionFTSTable,
			Columns: []ftsengine.Column{
				{Name: sessionFTSFieldTitle, Weight: 1},
				{Name: sessionFTSFieldUser, Weight: 3},
				{Name: sessionFTSFieldAssistant, Weight: 3},
				{Name: sessionFTSFieldAction, Weight: 2},
				{Name: sessionFTSFieldOwner, Weight: 1},
				{Name: sessionFTSFieldMTime, Unindexed: true},
			},
		},
		ftsengine.WithLogger(slog.Default()),
	)
	if err != nil {
		return nil, err
	}
	s.fts = engine
	partition := &dirpartition.MonthPartitionProvider{TimeFn: func(key mapstore.FileKey) (time.Time, error) {
		info, err := uuidv7filename.Parse(key.FileName)
		if err != nil {
			return time.Time{}, err
		}
		return info.Time, nil
	}}
	documents, err := mapstore.NewMapDirectoryStore(
		filepath.Join(s.baseDir, documentDirectory),
		true,
		partition,
		jsonencdec.JSONEncoderDecoder{},
		mapstore.WithDirLogger(slog.Default()),
		mapstore.WithDirFileListeners(s.ftsListener()),
	)
	if err != nil {
		_ = engine.Close()
		return nil, err
	}
	s.documents = documents

	attachments, err := mapstore.NewMapDirectoryStore(
		filepath.Join(s.baseDir, attachmentDirectory),
		true,
		AttachmentPartitionProvider{},
		jsonencdec.JSONEncoderDecoder{},
		mapstore.WithDirLogger(slog.Default()),
	)
	if err != nil {
		_ = documents.CloseAll()
		_ = engine.Close()
		return nil, err
	}
	s.attachments = attachments

	indexStore, err := mapstore.NewMapDirectoryStore(
		filepath.Join(s.baseDir, indexDirectory),
		true,
		partition,
		jsonencdec.JSONEncoderDecoder{},
		mapstore.WithDirLogger(slog.Default()),
	)
	if err != nil {
		_ = attachments.CloseAll()
		_ = documents.CloseAll()
		_ = engine.Close()
		return nil, err
	}
	s.index = indexStore

	if err := s.RebuildDerived(context.Background()); err != nil {
		_ = s.Close()
		return nil, err
	}
	if err := s.reconcileFTS(context.Background()); err != nil {
		_ = s.Close()
		return nil, err
	}
	maintenanceCtx, cancel := context.WithCancel(context.Background())
	s.maintenanceCancel = cancel
	backgroundutil.Launch(&s.maintenanceWG, "SessionStore FTS reconciliation", func() {
		if err := s.reconcileFTS(maintenanceCtx); err != nil {
			slog.Error("session store FTS reconciliation failed", "error", err)
		}
	}, nil)
	backgroundutil.Launch(
		&s.maintenanceWG,
		"SessionStore persistent document compaction",
		func() {
			err := s.CompactPersistentSessions(maintenanceCtx)
			if err != nil &&
				!errors.Is(err, context.Canceled) &&
				!errors.Is(err, ErrStoreClosed) {
				slog.Error(
					"session store persistent document compaction failed",
					"error", err,
				)
			}
		},
		nil,
	)
	return s, nil
}

func (s *Store) Close() error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.closed = true
	cancel := s.maintenanceCancel
	s.maintenanceCancel = nil
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	s.maintenanceWG.Wait()
	s.mu.Lock()
	defer s.mu.Unlock()
	var result error
	if s.documents != nil {
		result = errors.Join(result, s.documents.CloseAll())
		s.documents = nil
	}
	if s.index != nil {
		result = errors.Join(result, s.index.CloseAll())
		s.index = nil
	}
	if s.attachments != nil {
		result = errors.Join(result, s.attachments.CloseAll())
		s.attachments = nil
		s.attachmentSnapshotCache = nil
		s.attachmentSnapshotCacheBytes = 0
		s.attachmentSnapshotCacheTick = 0
	}
	s.ftsMu.Lock()
	if s.fts != nil {
		result = errors.Join(result, s.fts.Close())
		s.fts = nil
	}
	s.ftsMu.Unlock()
	return result
}

func (s *Store) HandleCheckpoint(_ context.Context, view workflowsessionRuntime.CheckpointView) error {
	if err := s.lock(); err != nil {
		return err
	}
	defer s.mu.Unlock()
	current, found, err := s.readDocument(view.Session.ID, false)
	if err != nil {
		return err
	}
	if found && current.Kind == sessionDocumentKindDeleted {
		return ErrSessionRetired
	}
	if !found ||
		current.Kind != sessionDocumentKindSession ||
		current.Base == nil {
		return ErrSessionNotFound
	}

	if view.Session.Conversation.Epoch != current.Base.Conversation.Epoch {
		return fmt.Errorf(
			"%w: Workflow checkpoint belongs to conversation epoch %d, current epoch is %d",
			ErrInvalidDocument,
			view.Session.Conversation.Epoch,
			current.Base.Conversation.Epoch,
		)
	}

	var base *basesession.Session
	if current.Base != nil {
		value := cloneBaseSession(*current.Base)
		base = &value
	}

	incoming := workflowsessionRuntime.StateFromSession(view.Session)
	if current.Workflow != nil {
		switch {
		case current.Workflow.WorkflowRevision > incoming.WorkflowRevision:
			return fmt.Errorf(
				"%w: stored Session revision %d is newer than checkpoint revision %d",
				ErrInvalidDocument,
				current.Workflow.WorkflowRevision,
				incoming.WorkflowRevision,
			)
		case current.Workflow.WorkflowRevision == incoming.WorkflowRevision &&
			current.Workflow.WorkflowEventSequence > incoming.WorkflowEventSequence:
			return fmt.Errorf(
				"%w: stored Session sequence %d is newer than checkpoint sequence %d",
				ErrInvalidDocument,
				current.Workflow.WorkflowEventSequence,
				incoming.WorkflowEventSequence,
			)
		case reflect.DeepEqual(*current.Workflow, incoming):
			return nil
		}
	}

	if err := s.writeDocument(view.Session); err != nil {
		return err
	}
	if err := s.writeIndexItem(sessionListItemForDocument(
		view.Session.ID,
		base,
		&incoming,
	)); err != nil {
		s.scheduleDerivedRepairLocked()
		markWorkflowReceiptDerivedIndexPending(
			&view.Session,
			view.CommandIDs,
		)
		if persistErr := s.writeDocument(view.Session); persistErr != nil {
			return errors.Join(
				&DerivedIndexError{Cause: err},
				persistErr,
			)
		}
		return &DerivedIndexError{Cause: err}
	}
	return nil
}

func markWorkflowReceiptDerivedIndexPending(
	session *workflowsessionRuntime.Session,
	commandIDs []basesession.CommandID,
) {
	if session == nil || len(commandIDs) == 0 {
		return
	}
	wanted := make(map[basesession.CommandID]struct{}, len(commandIDs))
	for _, id := range commandIDs {
		wanted[id] = struct{}{}
	}
	for index := range session.WorkflowCommands {
		if _, found := wanted[session.WorkflowCommands[index].ID]; !found {
			continue
		}
		session.WorkflowCommands[index].Receipt.Committed = true
		session.WorkflowCommands[index].Receipt.DerivedIndexPending = true
	}
}

func (s *Store) Restore(ctx context.Context, restorer workflowsessionRuntime.RuntimeRestorer) error {
	if restorer == nil {
		return errors.New("session runtime restorer is required")
	}
	if err := s.lock(); err != nil {
		return err
	}
	documents, err := s.allDocumentsWithoutAttachmentPresentations()
	s.mu.Unlock()
	if err != nil {
		return err
	}

	// BasePersistence restores deletion barriers and accepted Base deletion
	// commands. Workflow runtime restores only live extension state.
	for _, doc := range documents {
		if doc.Kind != sessionDocumentKindSession || doc.Base == nil {
			continue
		}
		state := workflowsessionRuntime.State{}
		if doc.Workflow != nil {
			state = cloneWorkflowState(*doc.Workflow)
		}
		session, composeErr := workflowsessionRuntime.SessionFromBase(
			cloneBaseSession(*doc.Base),
			state,
		)
		if composeErr != nil {
			return fmt.Errorf("compose Workflow Session %q: %w", doc.SessionID, composeErr)
		}
		if err := restorer.RestoreSession(ctx, session); err != nil {
			return fmt.Errorf("restore Workflow Session %q: %w", doc.SessionID, err)
		}
	}
	return nil
}

func (s *Store) ReadSession(id basesession.SessionID) (workflowsessionRuntime.Session, error) {
	if err := s.lock(); err != nil {
		return workflowsessionRuntime.Session{}, err
	}
	defer s.mu.Unlock()
	doc, found, err := s.readDocument(id, false)
	if err != nil {
		return workflowsessionRuntime.Session{}, err
	}
	if !found || doc.Kind != sessionDocumentKindSession || doc.Base == nil {
		return workflowsessionRuntime.Session{}, ErrSessionNotFound
	}
	state := workflowsessionRuntime.State{}
	if doc.Workflow != nil {
		state = cloneWorkflowState(*doc.Workflow)
	}
	return workflowsessionRuntime.SessionFromBase(
		cloneBaseSession(*doc.Base),
		state,
	)
}

func (s *Store) ReadWorkflow(id basesession.SessionID) (workflowsessionRuntime.WorkflowProjection, error) {
	session, err := s.ReadSession(id)
	if err != nil {
		return workflowsessionRuntime.WorkflowProjection{}, err
	}
	return workflowsessionRuntime.BuildWorkflowProjection(session), nil
}

func (s *Store) ReadExecution(
	sessionID basesession.SessionID,
	executionID workflowsessionRuntime.ExecutionID,
) (workflowsessionRuntime.Execution, error) {
	session, err := s.ReadSession(sessionID)
	if err != nil {
		return workflowsessionRuntime.Execution{}, err
	}
	for _, e := range session.Executions {
		if e.ID == executionID {
			return cloneExecution(e), nil
		}
	}
	return workflowsessionRuntime.Execution{}, ErrExecutionNotFound
}

func (s *Store) ListExecutions(request ListExecutionsRequest) ([]ExecutionListItem, error) {
	session, err := s.ReadSession(request.SessionID)
	if err != nil {
		return nil, err
	}
	items := []ExecutionListItem{}
	for _, e := range session.Executions {
		if request.ActiveOnly && e.State.Terminal() {
			continue
		}
		waitCount := 0
		for _, w := range e.Waits {
			if w.Status == workflowsessionRuntime.WaitStatusPending ||
				w.Status == workflowsessionRuntime.WaitStatusResolving {
				waitCount++
			}
		}
		items = append(items, ExecutionListItem{
			ID:        e.ID,
			Revision:  e.Revision,
			State:     e.State,
			CreatedAt: e.CreatedAt,
			UpdatedAt: e.UpdatedAt,
			Outcome:   cloneOutcome(e.Outcome),
			WaitCount: waitCount,
		})
	}
	sort.Slice(items, func(i, j int) bool {
		if !items[i].UpdatedAt.Equal(items[j].UpdatedAt) {
			return items[i].UpdatedAt.After(items[j].UpdatedAt)
		}
		return items[i].ID > items[j].ID
	})
	if request.Limit > 0 && len(items) > request.Limit {
		items = items[:request.Limit]
	}
	return items, nil
}

func (s *Store) ListSessions(request ListSessionsRequest) (SessionPage, error) {
	if err := s.lock(); err != nil {
		return SessionPage{}, err
	}
	defer s.mu.Unlock()
	if request.Owner != "" {
		return s.listSessionsForOwnerLocked(
			request,
			basesession.NormalizeSessionOwner(request.Owner),
		)
	}
	entries, next, err := s.index.ListFiles(
		mapstore.ListingConfig{SortOrder: mapstore.SortOrderDescending, PageSize: normalizePageSize(request.PageSize)},
		request.PageToken,
	)
	if err != nil {
		return SessionPage{}, err
	}
	items := []SessionListItem{}
	for _, entry := range entries {
		filename := filepathBase(entry.BaseRelativePath)
		if !strings.HasSuffix(filename, indexExtension) {
			continue
		}
		record, err := s.readIndexFile(filename)
		if err != nil {
			return SessionPage{}, err
		}
		items = append(items, record.Item)
	}
	return SessionPage{Items: items, NextPageToken: next}, nil
}

func (s *Store) SearchSessions(ctx context.Context, request SearchSessionsRequest) (SessionPage, error) {
	if err := s.lock(); err != nil {
		return SessionPage{}, err
	}
	defer s.mu.Unlock()
	if s.fts == nil {
		return SessionPage{}, ErrFTSDisabled
	}

	s.ftsMu.RLock()
	engine := s.fts
	query := sessionFTSQuery(
		request.Query,
		request.Owner,
	)
	hits, next, err := engine.Search(
		ctx,
		query,
		request.PageToken,
		normalizePageSize(request.PageSize),
	)
	s.ftsMu.RUnlock()
	if err != nil {
		return SessionPage{}, err
	}
	items := []SessionListItem{}
	seen := map[basesession.SessionID]struct{}{}
	for _, hit := range hits {
		info, err := uuidv7filename.Parse(filepathBase(hit.ID))
		if err != nil {
			return SessionPage{}, fmt.Errorf("%w: malformed FTS identity", ErrInvalidDocument)
		}
		id := basesession.SessionID(info.ID)
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		record, found, err := s.readIndex(id)
		if err != nil {
			return SessionPage{}, err
		}
		if found {
			items = append(items, record.Item)
		}
	}
	return SessionPage{Items: items, NextPageToken: next}, nil
}

// ExportSemanticSession returns a canonical JSON export document containing
// only durable Session facts from the authoritative Store document. It does
// not consult the live Runtime, setup bindings, Artifact Store, provider
// clients, callbacks, or frontend state.
//
// The returned jsonutil.JSONRawString is ready for transport and download.
// Consumers must not decode and encode it again only to download it.
func (s *Store) ExportSemanticSession(
	id basesession.SessionID,
) (jsonutil.JSONRawString, error) {
	exportDocument, err := s.readSemanticSessionExportDocument(id)
	if err != nil {
		return "", err
	}

	raw, err := jsonutil.EncodeCanonical(exportDocument)
	if err != nil {
		return "", fmt.Errorf("encode semantic session export: %w", err)
	}
	return jsonutil.JSONRawString(string(raw)), nil
}

func (s *Store) RebuildDerived(ctx context.Context) error {
	if err := s.lock(); err != nil {
		return err
	}
	defer s.mu.Unlock()

	return s.rebuildDerivedLocked(ctx)
}

// CompactPersistentSessions rewrites only documents that still retain
// reconstructible provider-input caches or legacy Workflow copies of those
// caches. It locks one document at a time, so normal session commands can
// proceed between migration writes.
func (s *Store) CompactPersistentSessions(ctx context.Context) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}

	if err := s.lock(); err != nil {
		return err
	}
	filenames, err := listAllStoreFiles(s.documents, documentExtension)
	s.mu.Unlock()
	if err != nil {
		return err
	}

	for _, filename := range filenames {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := func() error {
			if err := s.lock(); err != nil {
				return err
			}
			defer s.mu.Unlock()

			data, found, err := getExactStoreFileData(
				s.documents,
				filename,
				filename,
			)
			if err != nil || !found {
				return err
			}
			document, err := decodeStoreDocument(data)
			if err != nil {
				return err
			}
			changed, err := compactLegacySessionDocumentForPersistence(
				&document,
			)
			if err != nil || !changed {
				return err
			}
			return s.writeRawDocument(document.SessionID, document)
		}(); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) scheduleDerivedRepairLocked() {
	if s == nil || s.closed || s.repairPending {
		return
	}
	s.repairPending = true
	backgroundutil.Launch(
		&s.maintenanceWG,
		"SessionStore derived index repair",
		func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			defer func() {
				s.repairPending = false
			}()
			if s.closed {
				return
			}
			if err := s.rebuildDerivedLocked(context.Background()); err != nil {
				slog.Error(
					"session store derived index repair failed",
					"error",
					err,
				)
			}
			if err := s.reconcileFTS(context.Background()); err != nil {
				slog.Error(
					"session store FTS reconciliation failed",
					"error", err,
				)
			}
		},
		nil,
	)
}

func (s *Store) rebuildDerivedLocked(ctx context.Context) error {
	documents, err := s.allDocumentsWithoutAttachmentPresentations()
	if err != nil {
		return err
	}

	live := make(map[basesession.SessionID]struct{}, len(documents))
	for _, doc := range documents {
		if err := ctx.Err(); err != nil {
			return err
		}
		if doc.Kind == sessionDocumentKindSession &&
			doc.Base != nil {
			live[doc.SessionID] = struct{}{}
			if err := s.writeDocumentIndex(doc); err != nil {
				return err
			}
			continue
		}
		if doc.Kind == sessionDocumentKindDeleted {
			if err := s.deleteIndex(doc.SessionID); err != nil {
				return err
			}
		}
	}

	indexFiles, err := listAllStoreFiles(s.index, indexExtension)
	if err != nil {
		return err
	}
	for _, filename := range indexFiles {
		record, err := s.readIndexFile(filename)
		if err != nil {
			return err
		}
		if _, found := live[record.Item.ID]; found {
			continue
		}
		if err := s.index.DeleteFile(mapstore.FileKey{FileName: filename}); err != nil {
			return err
		}
	}
	return nil
}

// requestDerivedRepair avoids taking Store.mu from the mapstore listener,
// which can run during a document write that already owns that lock.
func (s *Store) requestDerivedRepair() {
	backgroundutil.Launch(&s.maintenanceWG, "SessionStore derived repair request", func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.closed {
			return
		}
		s.scheduleDerivedRepairLocked()
	}, nil)
}

// readSemanticSessionExportDocument returns detached values while Store.mu is
// held. JSON encoding can then run without blocking other Store operations.
func (s *Store) readSemanticSessionExportDocument(
	id basesession.SessionID,
) (SemanticSessionExport, error) {
	if err := s.lock(); err != nil {
		return SemanticSessionExport{}, err
	}
	defer s.mu.Unlock()

	document, found, err := s.readDocument(id, false)
	if err != nil {
		return SemanticSessionExport{}, err
	}
	if !found ||
		document.Kind != sessionDocumentKindSession ||
		document.Base == nil {
		return SemanticSessionExport{}, ErrSessionNotFound
	}

	exported := SemanticSessionExport{
		Base: cloneBaseSession(*document.Base),
	}
	if document.Workflow != nil {
		state := cloneWorkflowState(*document.Workflow)
		exported.Workflow = &state
	}
	return exported, nil
}
