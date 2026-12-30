package sessionstore

import (
	"fmt"
	"path/filepath"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/uuidutil"
	"github.com/flexigpt/mapstore-go"
	"github.com/flexigpt/mapstore-go/jsonencdec"
	"github.com/flexigpt/mapstore-go/uuidv7filename"
)

func (s *Store) lock() error {
	if s == nil {
		return ErrStoreClosed
	}
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return ErrStoreClosed
	}
	return nil
}

// compactSessionDocumentForPersistence removes BaseSession execution caches
// from every normal checkpoint. The document already owns detached copies, so
// this never mutates the live Runtime aggregate.
func compactSessionDocumentForPersistence(
	document *sessionDocument,
) bool {
	if document == nil || document.Base == nil {
		return false
	}
	return basesession.CompactSessionForPersistence(document.Base)
}

// compactLegacySessionDocumentForPersistence additionally removes provider
// input snapshots embedded by older Workflow Program snapshots. It is used by
// the one-time background migration, not by the normal checkpoint path.
func compactLegacySessionDocumentForPersistence(
	document *sessionDocument,
) (bool, error) {
	changed := compactSessionDocumentForPersistence(document)
	if document == nil || document.Workflow == nil {
		return changed, nil
	}
	workflowChanged, err := workflowsessionRuntime.CompactStateForPersistence(
		document.Workflow,
	)
	return changed || workflowChanged, err
}

func (s *Store) readDocument(
	id basesession.SessionID,
	hydrateAttachmentPresentations bool,
) (sessionDocument, bool, error) {
	if err := validateStoreSessionID(id); err != nil {
		return sessionDocument{}, false, err
	}

	filename, err := stableSessionFilename(id, documentExtension)
	if err != nil {
		return sessionDocument{}, false, err
	}
	data, found, err := getExactStoreFileData(
		s.documents,
		filename,
		string(id),
	)
	if err != nil {
		return sessionDocument{}, false, err
	}
	if !found {
		return sessionDocument{}, false, nil
	}
	doc, err := decodeStoreDocument(data)
	if err != nil {
		return sessionDocument{}, false, err
	}
	if doc.Base != nil && hydrateAttachmentPresentations {
		s.hydrateBaseAttachmentPresentations(doc.Base)
	}
	if doc.SessionID != id {
		return sessionDocument{}, false, fmt.Errorf(
			"%w: document identity differs from requested Session ID",
			ErrInvalidDocument,
		)
	}
	return doc, true, nil
}

func (s *Store) writeDocument(session workflowsessionRuntime.Session) error {
	current, found, err := s.readDocument(session.ID, false)
	if err != nil {
		return err
	}
	if !found ||
		current.Kind != sessionDocumentKindSession ||
		current.Base == nil {
		return ErrSessionNotFound
	}

	base := cloneBaseSession(*current.Base)
	state := cloneWorkflowState(
		workflowsessionRuntime.StateFromSession(session),
	)
	doc := sessionDocument{
		SchemaVersion: basesession.SchemaVersion,
		Kind:          sessionDocumentKindSession,
		SessionID:     session.ID,
		Base:          &base,
		Workflow:      &state,
	}
	return s.writeRawDocument(session.ID, doc)
}

func (s *Store) writeRawDocument(id basesession.SessionID, doc sessionDocument) error {
	filename, err := stableSessionFilename(id, documentExtension)
	if err != nil {
		return err
	}
	if doc.SessionID != id {
		return fmt.Errorf("%w: document identity differs from filename identity", ErrInvalidDocument)
	}

	if err := validateStoreDocument(doc); err != nil {
		return err
	}

	raw, err := jsonutil.EncodeCanonical(doc)
	if err != nil {
		return err
	}
	if len(raw) > maximumDocumentBytes {
		return fmt.Errorf("%w: document too large", ErrInvalidDocument)
	}
	var data map[string]any
	if err := jsonutil.DecodeCanonicalInto(raw, &data); err != nil {
		return err
	}

	return s.documents.SetFileData(mapstore.FileKey{FileName: filename}, data)
}

func (s *Store) writeDocumentIndex(document sessionDocument) error {
	return s.writeIndexItem(sessionListItemForDocument(
		document.SessionID,
		document.Base,
		document.Workflow,
	))
}

func sessionListItemForDocument(
	id basesession.SessionID,
	base *basesession.Session,
	workflow *workflowsessionRuntime.State,
) SessionListItem {
	item := SessionListItem{ID: id}

	if base != nil {
		activeTurns := make([]string, 0, len(base.Turns))
		for _, turn := range base.Turns {
			if !turn.State.Terminal() {
				activeTurns = append(activeTurns, string(turn.ID))
			}
		}
		item = SessionListItem{
			ID:            base.ID,
			Revision:      base.Revision,
			Title:         base.Title,
			Owner:         basesession.NormalizeSessionOwner(base.Owner),
			CreatedAt:     base.CreatedAt,
			UpdatedAt:     base.UpdatedAt,
			TurnCount:     len(base.Turns),
			ActiveTurnIDs: activeTurns,
		}
	}

	if workflow == nil {
		return item
	}

	item.WorkflowRevision = workflow.WorkflowRevision
	item.WorkflowUpdatedAt = workflow.WorkflowUpdatedAt

	activeExecutions := make([]workflowsessionRuntime.ExecutionID, 0, len(workflow.Executions))
	for _, execution := range workflow.Executions {
		if !execution.State.Terminal() {
			activeExecutions = append(activeExecutions, execution.ID)
		}
	}
	item.ExecutionCount = len(workflow.Executions)
	item.ActiveExecutionIDs = activeExecutions
	return item
}

func (s *Store) writeIndexItem(item SessionListItem) error {
	record := sessionIndexRecord{
		SchemaVersion: basesession.SchemaVersion,
		Item:          item,
	}
	filename, err := stableSessionFilename(item.ID, indexExtension)
	if err != nil {
		return err
	}
	data, err := jsonencdec.StructWithJSONTagsToMap(&record)
	if err != nil {
		return err
	}
	return s.index.SetFileData(mapstore.FileKey{FileName: filename}, data)
}

func (s *Store) deleteIndex(id basesession.SessionID) error {
	filename, err := stableSessionFilename(id, indexExtension)
	if err != nil {
		return err
	}
	_, found, err := getExactStoreFileData(
		s.index,
		filename,
		string(id),
	)
	if err != nil || !found {
		return err
	}
	return s.index.DeleteFile(mapstore.FileKey{FileName: filename})
}

func (s *Store) readIndex(id basesession.SessionID) (sessionIndexRecord, bool, error) {
	filename, err := stableSessionFilename(id, indexExtension)
	if err != nil {
		return sessionIndexRecord{}, false, err
	}
	if err := validateStoreSessionID(id); err != nil {
		return sessionIndexRecord{}, false, err
	}
	data, found, err := getExactStoreFileData(s.index, filename, string(id))
	if err != nil || !found {
		return sessionIndexRecord{}, false, err
	}
	si, err := decodeSessionIndexRecord(filepath.Base(filename), data)
	return si, true, err
}

func (s *Store) readIndexFile(filename string) (sessionIndexRecord, error) {
	data, err := s.index.GetFileData(mapstore.FileKey{FileName: filename}, false)
	if err != nil {
		return sessionIndexRecord{}, err
	}
	return decodeSessionIndexRecord(filename, data)
}

func decodeSessionIndexRecord(
	filename string,
	data map[string]any,
) (sessionIndexRecord, error) {
	raw, err := jsonutil.EncodeCanonical(data)
	if err != nil {
		return sessionIndexRecord{}, err
	}

	var record sessionIndexRecord
	if err := jsonutil.DecodeCanonicalObjectInto(
		raw,
		&record,
		maximumDocumentBytes,
	); err != nil {
		return sessionIndexRecord{}, err
	}
	if record.SchemaVersion != basesession.SchemaVersion {
		return sessionIndexRecord{}, fmt.Errorf("%w: unsupported index schema", ErrInvalidDocument)
	}
	if err := validateStoreSessionID(record.Item.ID); err != nil {
		return sessionIndexRecord{}, err
	}
	expected, err := stableSessionFilename(record.Item.ID, indexExtension)
	if err != nil {
		return sessionIndexRecord{}, err
	}
	if expected != filename {
		return sessionIndexRecord{}, fmt.Errorf("%w: index identity mismatch", ErrInvalidDocument)
	}
	record.Item.Owner = basesession.NormalizeSessionOwner(
		record.Item.Owner,
	)
	return record, nil
}

func (s *Store) allDocumentsWithoutAttachmentPresentations() ([]sessionDocument, error) {
	return s.allDocumentsWithAttachmentPresentations(false)
}

func (s *Store) allDocumentsWithAttachmentPresentations(
	hydrateAttachmentPresentations bool,
) ([]sessionDocument, error) {
	filenames, err := listAllStoreFiles(s.documents, documentExtension)
	if err != nil {
		return nil, err
	}
	out := make([]sessionDocument, 0, len(filenames))
	for _, filename := range filenames {
		data, err := s.documents.GetFileData(mapstore.FileKey{FileName: filename}, false)
		if err != nil {
			return nil, err
		}
		doc, err := decodeStoreDocument(data)
		if err != nil {
			return nil, err
		}
		expected, err := stableSessionFilename(doc.SessionID, documentExtension)
		if err != nil {
			return nil, err
		}
		if expected != filename {
			return nil, fmt.Errorf(
				"%w: document filename identity mismatch",
				ErrInvalidDocument,
			)
		}
		out = append(out, doc)
	}
	if hydrateAttachmentPresentations {
		sessions := make(
			[]*basesession.Session,
			0,
			len(out),
		)
		for index := range out {
			if out[index].Base != nil {
				sessions = append(sessions, out[index].Base)
			}
		}
		s.hydrateBaseAttachmentPresentations(sessions...)
	}
	return out, nil
}

func cloneWorkflowState(
	v workflowsessionRuntime.State,
) workflowsessionRuntime.State {
	return workflowsessionRuntime.CloneState(v)
}

func cloneExecution(v workflowsessionRuntime.Execution) workflowsessionRuntime.Execution {
	return jsonutil.CloneJSONInValue(v)
}

func cloneOutcome(v *workflowsessionRuntime.ExecutionOutcome) *workflowsessionRuntime.ExecutionOutcome {
	if v == nil {
		return nil
	}
	output := *v
	if v.Error != nil {
		output.Error = &workflowsessionRuntime.SanitizedError{
			Code:      v.Error.Code,
			Category:  v.Error.Category,
			Message:   v.Error.Message,
			Retryable: v.Error.Retryable,
			StepPath:  v.Error.StepPath,
			Effect:    v.Error.Effect,
			Details:   v.Error.Details.Clone(),
			Causes:    append([]workflowsessionRuntime.SanitizedError(nil), v.Error.Causes...),
		}
	}
	return &output
}

func normalizePageSize(n int) int {
	if n <= 0 {
		return defaultPageSize
	}
	if n > maxPageSize {
		return maxPageSize
	}
	return n
}

func filepathBase(p string) string {
	return filepath.Base(p)
}

func stableSessionFilename(id basesession.SessionID, ext string) (string, error) {
	if err := validateStoreSessionID(id); err != nil {
		return "", err
	}
	info, err := uuidv7filename.Build(string(id), "Session", strings.TrimPrefix(ext, "."))
	if err != nil {
		return "", err
	}
	return info.FileName, nil
}

// getExactStoreFileData uses the deterministic MapDirectoryStore key directly.
// The listing fallback is only for a missing-file distinction or a store that
// needs a one-time partition cache refresh after an I/O error.
func getExactStoreFileData(
	store *mapstore.MapDirectoryStore,
	filename string,
	prefix string,
) (data map[string]any, found bool, err error) {
	if store == nil {
		return nil, false, ErrStoreClosed
	}

	data, err = store.GetFileData(
		mapstore.FileKey{FileName: filename},
		false,
	)
	if err == nil {
		return data, true, nil
	}

	found, lookupErr := hasExactStoreFile(store, filename, prefix)
	if lookupErr != nil {
		return nil, false, lookupErr
	}
	if !found {
		return nil, false, nil
	}

	data, retryErr := store.GetFileData(
		mapstore.FileKey{FileName: filename},
		false,
	)
	if retryErr != nil {
		return nil, false, retryErr
	}
	return data, true, nil
}

func hasExactStoreFile(store *mapstore.MapDirectoryStore, filename, prefix string) (bool, error) {
	token := ""
	seenTokens := map[string]struct{}{}
	for {
		entries, next, err := store.ListFiles(
			mapstore.ListingConfig{
				FilenamePrefix: prefix,
				PageSize:       maxPageSize,
			},
			token,
		)
		if err != nil {
			return false, err
		}
		for _, entry := range entries {
			if filepath.Base(entry.BaseRelativePath) == filename {
				return true, nil
			}
		}
		if next == "" {
			return false, nil
		}
		if _, duplicate := seenTokens[next]; duplicate {
			return false, fmt.Errorf("%w: repeated listing cursor", ErrInvalidDocument)
		}
		seenTokens[next] = struct{}{}
		token = next
	}
}

func listAllStoreFiles(store *mapstore.MapDirectoryStore, ext string) ([]string, error) {
	out := []string{}
	token := ""
	seenTokens := map[string]struct{}{}
	seenFiles := map[string]struct{}{}
	for {
		entries, next, err := store.ListFiles(
			mapstore.ListingConfig{SortOrder: mapstore.SortOrderDescending, PageSize: maxPageSize},
			token,
		)
		if err != nil {
			return nil, err
		}
		for _, e := range entries {
			filename := filepath.Base(e.BaseRelativePath)
			if strings.HasSuffix(filename, ext) {
				if _, duplicate := seenFiles[filename]; duplicate {
					continue
				}
				seenFiles[filename] = struct{}{}
				out = append(out, filename)
			}
		}
		if next == "" {
			return out, nil
		}
		if _, duplicate := seenTokens[next]; duplicate {
			return nil, fmt.Errorf("%w: repeated listing cursor", ErrInvalidDocument)
		}
		seenTokens[next] = struct{}{}
		token = next
	}
}

func decodeStoreDocument(data map[string]any) (sessionDocument, error) {
	raw, err := jsonutil.EncodeCanonical(data)
	if err != nil {
		return sessionDocument{}, err
	}
	return decodeStoreDocumentJSON(raw)
}

func decodeStoreDocumentJSON(raw []byte) (sessionDocument, error) {
	if len(raw) > maximumDocumentBytes {
		return sessionDocument{}, fmt.Errorf("%w: document exceeds size limit", ErrInvalidDocument)
	}

	canonical, err := jsonutil.CanonicalizeObject(
		raw,
		maximumDocumentBytes,
	)
	if err != nil {
		return sessionDocument{}, fmt.Errorf("%w: %w", ErrInvalidDocument, err)
	}
	var doc sessionDocument
	if err := jsonutil.DecodeCanonicalObjectInto(
		canonical,
		&doc,
		maximumDocumentBytes,
	); err != nil {
		return sessionDocument{}, fmt.Errorf("%w: %w", ErrInvalidDocument, err)
	}
	if err := validateStoreDocument(doc); err != nil {
		return sessionDocument{}, err
	}
	return doc, nil
}

func validateStoreSessionID(id basesession.SessionID) error {
	return validateStoreSessionIDText(string(id))
}

// validateStoreSessionIDText validates the one canonical Store identity used
// by normal base-session documents and Workflow Session documents.
func validateStoreSessionIDText(id string) error {
	if err := uuidutil.ValidateUUIDv7(id); err != nil {
		return fmt.Errorf("%w: invalid session id: %w", ErrInvalidDocument, err)
	}
	return nil
}

func validateStoreDocument(doc sessionDocument) error {
	if doc.SchemaVersion != basesession.SchemaVersion {
		return fmt.Errorf("%w: unsupported schema version %q", ErrInvalidDocument, doc.SchemaVersion)
	}
	if err := validateStoreSessionID(doc.SessionID); err != nil {
		return err
	}

	switch doc.Kind {
	case sessionDocumentKindSession:
		if doc.Base == nil || doc.DeletedAt != nil {
			return fmt.Errorf("%w: malformed live session document", ErrInvalidDocument)
		}
		if err := validateBaseSession(*doc.Base, doc.SessionID); err != nil {
			return err
		}
		if doc.Workflow != nil {
			if err := doc.Workflow.Validate(*doc.Base); err != nil {
				return fmt.Errorf("%w: %w", ErrInvalidDocument, err)
			}
		}

	case sessionDocumentKindDeleted:
		if doc.Base != nil ||
			doc.Workflow != nil ||
			doc.DeletedAt == nil ||
			doc.DeletedAt.IsZero() {
			return fmt.Errorf("%w: malformed session tombstone", ErrInvalidDocument)
		}
		if err := (basesession.SessionTombstone{
			SessionID: doc.SessionID,
			DeletedAt: doc.DeletedAt.UTC(),
			Commands:  cloneBaseTombstoneCommands(doc.BaseCommands),
		}).Validate(); err != nil {
			return fmt.Errorf("%w: %w", ErrInvalidDocument, err)
		}
	default:
		return fmt.Errorf("%w: unsupported document kind %q", ErrInvalidDocument, doc.Kind)
	}
	return nil
}
