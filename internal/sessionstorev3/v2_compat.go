package sessionstorev3

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/mapstore-go"
	"github.com/flexigpt/mapstore-go/jsonencdec"
	"github.com/flexigpt/mapstore-go/uuidv7filename"
)

type V2SchemaVersion string

const V2SessionSchemaVersion V2SchemaVersion = "session-runtime/v2"

type V2ListSessionsRequest struct {
	PageToken string `json:"pageToken,omitempty"`
	PageSize  int    `json:"pageSize,omitempty"`
}

type V2SearchSessionsRequest struct {
	Query     string `json:"query"`
	PageToken string `json:"pageToken,omitempty"`
	PageSize  int    `json:"pageSize,omitempty"`
}

type V2SessionListItem struct {
	ID           sessionRuntime.SessionID `json:"id"`
	Revision     sessionRuntime.Revision  `json:"revision"`
	Title        string                   `json:"title,omitempty"`
	CreatedAt    time.Time                `json:"createdAt"`
	ModifiedAt   time.Time                `json:"modifiedAt"`
	RunCount     int                      `json:"runCount"`
	ActiveRunIDs []sessionRuntime.RunID   `json:"activeRunIDs,omitempty"`
}

type V2SessionPage struct {
	Items         []V2SessionListItem `json:"items"`
	NextPageToken string              `json:"nextPageToken,omitempty"`
}

type V2ConversationProjection struct {
	SchemaVersion    V2SchemaVersion                    `json:"schemaVersion"`
	SessionID        sessionRuntime.SessionID           `json:"sessionID"`
	SessionRevision  sessionRuntime.Revision            `json:"sessionRevision"`
	Title            string                             `json:"title,omitempty"`
	CreatedAt        time.Time                          `json:"createdAt"`
	ModifiedAt       time.Time                          `json:"modifiedAt"`
	Messages         []sessionRuntime.TranscriptMessage `json:"messages"`
	AssociatedRunIDs []sessionRuntime.RunID             `json:"associatedRunIDs,omitempty"`
}

type V2ListSessionRunsRequest struct {
	SessionID  sessionRuntime.SessionID `json:"sessionID"`
	ActiveOnly bool                     `json:"activeOnly,omitempty"`
	Limit      int                      `json:"limit,omitempty"`
}

type V2RunListItem struct {
	ID               sessionRuntime.RunID       `json:"id"`
	Revision         sessionRuntime.Revision    `json:"revision"`
	State            sessionRuntime.RunState    `json:"state"`
	CreatedAt        time.Time                  `json:"createdAt"`
	UpdatedAt        time.Time                  `json:"updatedAt"`
	PendingWaitCount int                        `json:"pendingWaitCount"`
	Outcome          *sessionRuntime.RunOutcome `json:"outcome,omitempty"`
}

const (
	v2CompatibilitySchemaVersion = "session-runtime/v2-canonical-compat"
	v2DocumentExtension          = ".v2session"
)

type v2DocumentKind string

const (
	v2DocumentKindSession v2DocumentKind = "session"
	v2DocumentKindDeleted v2DocumentKind = "deleted"
)

type v2Document struct {
	SchemaVersion string                  `json:"schemaVersion"`
	Kind          v2DocumentKind          `json:"kind"`
	Session       *sessionRuntime.Session `json:"session,omitempty"`
	Runs          []sessionRuntime.Run    `json:"runs,omitempty"`
	DeletedAt     *time.Time              `json:"deletedAt,omitempty"`
}

// V2Compatibility hosts Session V2 checkpoints inside the canonical V3 Store
// base directory. It preserves V2 transport contracts while the SessionStore
// package owns all persistence and recovery behavior.
type V2Compatibility struct {
	store *Store
}

func (s *Store) V2Compatibility() *V2Compatibility {
	if s == nil {
		return nil
	}
	return &V2Compatibility{store: s}
}

func (c *V2Compatibility) HandleCheckpoint(
	_ context.Context,
	view sessionRuntime.RuntimeCheckpointView,
) error {
	if c == nil || c.store == nil {
		return ErrStoreClosed
	}
	if err := c.store.lock(); err != nil {
		return err
	}
	defer c.store.mu.Unlock()

	incomingSession := projectV2Session(view.Session)
	incoming := v2Document{
		SchemaVersion: v2CompatibilitySchemaVersion,
		Kind:          v2DocumentKindSession,
		Session:       &incomingSession,
	}
	if view.Run != nil {
		incoming.Runs = []sessionRuntime.Run{
			projectV2Run(*view.Run),
		}
	}

	current, found, err := c.readDocumentLocked(view.Session.ID)
	if err != nil {
		return err
	}
	if found && current.Kind == v2DocumentKindDeleted {
		return nil
	}
	if found && current.Session != nil {
		if current.Session.Revision > incoming.Session.Revision ||
			(current.Session.Revision == incoming.Session.Revision &&
				current.Session.UpdatedAt.After(incoming.Session.UpdatedAt)) {
			currentSession := projectV2Session(*current.Session)
			incoming.Session = &currentSession
		}
		incoming.Runs = append(
			[]sessionRuntime.Run(nil),
			current.Runs...,
		)
		for _, run := range viewRuns(view) {
			mergeV2Run(&incoming.Runs, projectV2Run(run))
		}
	}
	reconcileV2RunAssociations(incoming.Session, incoming.Runs)

	return c.writeDocumentLocked(incoming)
}

func (c *V2Compatibility) HandleSessionDeleted(
	_ context.Context,
	id sessionRuntime.SessionID,
) error {
	if c == nil || c.store == nil {
		return ErrStoreClosed
	}
	if err := c.store.lock(); err != nil {
		return err
	}
	defer c.store.mu.Unlock()

	now := time.Now().UTC()
	return c.writeDocumentLocked(v2Document{
		SchemaVersion: v2CompatibilitySchemaVersion,
		Kind:          v2DocumentKindDeleted,
		Session:       &sessionRuntime.Session{ID: id},
		DeletedAt:     &now,
	})
}

func (c *V2Compatibility) Restore(
	ctx context.Context,
	restorer sessionRuntime.RuntimeRestorer,
) error {
	if c == nil || c.store == nil {
		return ErrStoreClosed
	}
	if restorer == nil {
		return errors.New("session runtime restorer is required")
	}
	if err := c.store.lock(); err != nil {
		return err
	}
	documents, err := c.allDocumentsLocked()
	c.store.mu.Unlock()
	if err != nil {
		return err
	}

	if retired, supported := restorer.(sessionRuntime.RetiredSessionRestorer); supported {
		for _, document := range documents {
			if document.Kind != v2DocumentKindDeleted || document.Session == nil {
				continue
			}
			if err := retired.RestoreRetiredSession(ctx, document.Session.ID); err != nil {
				return err
			}
		}
	}

	for _, document := range documents {
		if document.Kind != v2DocumentKindSession || document.Session == nil {
			continue
		}
		if err := restorer.RestoreSession(ctx, projectV2Session(*document.Session)); err != nil {
			return err
		}
	}
	for _, document := range documents {
		if document.Kind != v2DocumentKindSession || document.Session == nil {
			continue
		}
		for _, run := range orderedV2Runs(document) {
			if err := restorer.RestoreRun(ctx, projectV2Run(run)); err != nil {
				return err
			}
		}
	}
	return nil
}

func (c *V2Compatibility) ReadSession(
	_ context.Context,
	id sessionRuntime.SessionID,
	_ bool,
) (sessionRuntime.Session, error) {
	document, err := c.requireDocument(id)
	if err != nil {
		return sessionRuntime.Session{}, err
	}
	return projectV2Session(*document.Session), nil
}

func (c *V2Compatibility) ReadConversation(
	ctx context.Context,
	id sessionRuntime.SessionID,
	forceFetch bool,
) (V2ConversationProjection, error) {
	session, err := c.ReadSession(ctx, id, forceFetch)
	if err != nil {
		return V2ConversationProjection{}, err
	}
	return V2ConversationProjection{
		SchemaVersion:    V2SessionSchemaVersion,
		SessionID:        session.ID,
		SessionRevision:  session.Revision,
		Title:            session.Title,
		CreatedAt:        session.CreatedAt,
		ModifiedAt:       session.UpdatedAt,
		Messages:         session.Transcript,
		AssociatedRunIDs: append([]sessionRuntime.RunID(nil), session.RunIDs...),
	}, nil
}

func (c *V2Compatibility) ReadRun(
	_ context.Context,
	sessionID sessionRuntime.SessionID,
	runID sessionRuntime.RunID,
	_ bool,
) (sessionRuntime.RunSnapshot, error) {
	document, err := c.requireDocument(sessionID)
	if err != nil {
		return sessionRuntime.RunSnapshot{}, err
	}
	for _, run := range document.Runs {
		if run.ID == runID {
			return sessionRuntime.RunSnapshot{
				SessionID:       sessionID,
				SessionRevision: document.Session.Revision,
				Run:             projectV2Run(run),
			}, nil
		}
	}
	return sessionRuntime.RunSnapshot{}, ErrRunNotFound
}

func (c *V2Compatibility) ListSessionRuns(
	_ context.Context,
	request V2ListSessionRunsRequest,
) ([]V2RunListItem, error) {
	document, err := c.requireDocument(request.SessionID)
	if err != nil {
		return nil, err
	}

	output := make([]V2RunListItem, 0, len(document.Runs))
	for _, run := range orderedV2Runs(document) {
		if request.ActiveOnly && run.State.Terminal() {
			continue
		}
		waitCount := 0
		for _, wait := range run.WaitingRequests {
			if wait.Status == sessionRuntime.WaitStatusPending ||
				wait.Status == sessionRuntime.WaitStatusResolving {
				waitCount++
			}
		}
		output = append(output, V2RunListItem{
			ID:               run.ID,
			Revision:         run.Revision,
			State:            run.State,
			CreatedAt:        run.CreatedAt,
			UpdatedAt:        run.UpdatedAt,
			PendingWaitCount: waitCount,
			Outcome:          cloneV2Outcome(run.Outcome),
		})
	}
	sort.Slice(output, func(left, right int) bool {
		if !output[left].UpdatedAt.Equal(output[right].UpdatedAt) {
			return output[left].UpdatedAt.After(output[right].UpdatedAt)
		}
		return output[left].ID > output[right].ID
	})
	if request.Limit > 0 && len(output) > request.Limit {
		output = output[:request.Limit]
	}
	return output, nil
}

func (c *V2Compatibility) ListSessions(
	_ context.Context,
	request V2ListSessionsRequest,
) (V2SessionPage, error) {
	documents, err := c.liveDocuments()
	if err != nil {
		return V2SessionPage{}, err
	}

	items := make([]V2SessionListItem, 0, len(documents))
	for _, document := range documents {
		items = append(items, v2SessionListItem(document))
	}
	sort.Slice(items, func(left, right int) bool {
		if !items[left].ModifiedAt.Equal(items[right].ModifiedAt) {
			return items[left].ModifiedAt.After(items[right].ModifiedAt)
		}
		return items[left].ID > items[right].ID
	})
	return pageV2Sessions(items, request.PageToken, request.PageSize)
}

func (c *V2Compatibility) SearchSessions(
	ctx context.Context,
	request V2SearchSessionsRequest,
) (V2SessionPage, error) {
	documents, err := c.liveDocuments()
	if err != nil {
		return V2SessionPage{}, err
	}

	query := strings.ToLower(strings.TrimSpace(request.Query))
	items := make([]V2SessionListItem, 0, len(documents))
	for _, document := range documents {
		if err := ctx.Err(); err != nil {
			return V2SessionPage{}, err
		}
		if query != "" && !v2DocumentMatches(*document.Session, query) {
			continue
		}
		items = append(items, v2SessionListItem(document))
	}
	sort.Slice(items, func(left, right int) bool {
		if !items[left].ModifiedAt.Equal(items[right].ModifiedAt) {
			return items[left].ModifiedAt.After(items[right].ModifiedAt)
		}
		return items[left].ID > items[right].ID
	})
	return pageV2Sessions(items, request.PageToken, request.PageSize)
}

func (c *V2Compatibility) ExportSession(
	_ context.Context,
	id sessionRuntime.SessionID,
) ([]byte, error) {
	document, err := c.requireDocument(id)
	if err != nil {
		return nil, err
	}
	return json.MarshalIndent(document, "", "  ")
}

func (c *V2Compatibility) requireDocument(
	id sessionRuntime.SessionID,
) (v2Document, error) {
	if c == nil || c.store == nil {
		return v2Document{}, ErrStoreClosed
	}
	if err := c.store.lock(); err != nil {
		return v2Document{}, err
	}
	defer c.store.mu.Unlock()

	document, found, err := c.readDocumentLocked(id)
	if err != nil {
		return v2Document{}, err
	}
	if !found || document.Kind != v2DocumentKindSession || document.Session == nil {
		return v2Document{}, ErrSessionNotFound
	}
	return document, nil
}

func (c *V2Compatibility) liveDocuments() ([]v2Document, error) {
	if c == nil || c.store == nil {
		return nil, ErrStoreClosed
	}
	if err := c.store.lock(); err != nil {
		return nil, err
	}
	defer c.store.mu.Unlock()

	all, err := c.allDocumentsLocked()
	if err != nil {
		return nil, err
	}
	output := make([]v2Document, 0, len(all))
	for _, document := range all {
		if document.Kind == v2DocumentKindSession && document.Session != nil {
			output = append(output, document)
		}
	}
	return output, nil
}

func (c *V2Compatibility) readDocumentLocked(
	id sessionRuntime.SessionID,
) (v2Document, bool, error) {
	if err := validateStoreSessionIDText(string(id)); err != nil {
		return v2Document{}, false, err
	}
	filename, err := stableV2Filename(id)
	if err != nil {
		return v2Document{}, false, err
	}
	found, err := hasExactStoreFile(
		c.store.v2Documents,
		filename,
		string(id),
	)
	if err != nil || !found {
		return v2Document{}, false, err
	}
	data, err := c.store.v2Documents.GetFileData(
		mapstore.FileKey{FileName: filename},
		false,
	)
	if err != nil {
		return v2Document{}, false, err
	}
	raw, err := json.Marshal(data)
	if err != nil {
		return v2Document{}, false, err
	}
	document, err := decodeV2DocumentJSON(raw)
	if err != nil {
		return v2Document{}, false, err
	}
	if document.Session == nil || document.Session.ID != id {
		return v2Document{}, false, ErrInvalidDocument
	}
	return document, true, nil
}

func (c *V2Compatibility) writeDocumentLocked(
	document v2Document,
) error {
	if c.store.v2Documents == nil {
		return ErrStoreClosed
	}
	if err := validateV2Document(document); err != nil {
		return err
	}

	raw, err := json.Marshal(document)
	if err != nil {
		return err
	}
	if len(raw) > maximumDocumentBytes {
		return fmt.Errorf("%w: compatibility document exceeds size limit", ErrInvalidDocument)
	}

	filename, err := stableV2Filename(document.Session.ID)
	if err != nil {
		return err
	}
	data, err := jsonencdec.StructWithJSONTagsToMap(&document)
	if err != nil {
		return err
	}
	return c.store.v2Documents.SetFileData(
		mapstore.FileKey{FileName: filename},
		data,
	)
}

func (c *V2Compatibility) allDocumentsLocked() ([]v2Document, error) {
	if c.store.v2Documents == nil {
		return nil, ErrStoreClosed
	}
	filenames, err := listAllStoreFiles(c.store.v2Documents, v2DocumentExtension)
	if err != nil {
		return nil, err
	}
	output := make([]v2Document, 0, len(filenames))
	for _, filename := range filenames {
		data, readErr := c.store.v2Documents.GetFileData(
			mapstore.FileKey{FileName: filename},
			false,
		)
		if readErr != nil {
			return nil, readErr
		}
		raw, marshalErr := json.Marshal(data)
		if marshalErr != nil {
			return nil, marshalErr
		}
		document, decodeErr := decodeV2DocumentJSON(raw)
		if decodeErr != nil {
			return nil, decodeErr
		}
		output = append(output, document)
	}
	return output, nil
}

func stableV2Filename(id sessionRuntime.SessionID) (string, error) {
	if err := validateStoreSessionIDText(string(id)); err != nil {
		return "", err
	}
	info, err := uuidv7filename.Build(
		string(id),
		"Session",
		strings.TrimPrefix(v2DocumentExtension, "."),
	)
	if err != nil {
		return "", err
	}
	return info.FileName, nil
}

func decodeV2DocumentJSON(raw []byte) (v2Document, error) {
	if len(raw) > maximumDocumentBytes {
		return v2Document{}, fmt.Errorf(
			"%w: compatibility document exceeds size limit",
			ErrInvalidDocument,
		)
	}

	document, err := jsonutil.DecodeJSONRaw[v2Document](raw)
	if err != nil {
		return v2Document{}, fmt.Errorf(
			"%w: decode compatibility document: %w",
			ErrInvalidDocument,
			err,
		)
	}
	if err := validateV2Document(document); err != nil {
		return v2Document{}, err
	}
	return document, nil
}

func validateV2Document(document v2Document) error {
	if document.SchemaVersion != v2CompatibilitySchemaVersion {
		return fmt.Errorf("%w: unsupported compatibility schema", ErrUnsupportedStore)
	}
	if document.Session == nil || document.Session.ID == "" {
		return fmt.Errorf("%w: compatibility document has no session", ErrInvalidDocument)
	}
	if err := validateStoreSessionIDText(string(document.Session.ID)); err != nil {
		return err
	}

	switch document.Kind {
	case v2DocumentKindSession:
		if document.DeletedAt != nil {
			return fmt.Errorf("%w: live compatibility document has deletion data", ErrInvalidDocument)
		}
		return validateV2LiveDocument(document)

	case v2DocumentKindDeleted:
		if document.DeletedAt == nil ||
			document.DeletedAt.IsZero() ||
			len(document.Runs) != 0 {
			return fmt.Errorf("%w: malformed compatibility tombstone", ErrInvalidDocument)
		}
		return nil

	default:
		return fmt.Errorf(
			"%w: unsupported compatibility document kind %q",
			ErrInvalidDocument,
			document.Kind,
		)
	}
}

func validateV2LiveDocument(document v2Document) error {
	session := document.Session
	if session == nil ||
		session.Revision == 0 ||
		session.CreatedAt.IsZero() ||
		session.UpdatedAt.IsZero() {
		return fmt.Errorf("%w: invalid compatibility session identity or revision", ErrInvalidDocument)
	}

	runs := make(map[sessionRuntime.RunID]struct{}, len(document.Runs))
	for _, run := range document.Runs {
		if strings.TrimSpace(string(run.ID)) == "" ||
			run.SessionID != session.ID ||
			run.Revision == 0 ||
			run.CreatedAt.IsZero() ||
			run.UpdatedAt.IsZero() {
			return fmt.Errorf("%w: invalid compatibility run identity or revision", ErrInvalidDocument)
		}
		if _, duplicate := runs[run.ID]; duplicate {
			return fmt.Errorf("%w: duplicate compatibility run %q", ErrInvalidDocument, run.ID)
		}
		runs[run.ID] = struct{}{}
	}

	associated := make(map[sessionRuntime.RunID]struct{}, len(session.RunIDs))
	for _, runID := range session.RunIDs {
		if _, found := runs[runID]; !found {
			return fmt.Errorf("%w: associated compatibility run %q is missing", ErrInvalidDocument, runID)
		}
		if _, duplicate := associated[runID]; duplicate {
			return fmt.Errorf("%w: duplicate associated compatibility run %q", ErrInvalidDocument, runID)
		}
		associated[runID] = struct{}{}
	}
	if len(associated) != len(runs) {
		return fmt.Errorf("%w: compatibility run associations differ from stored runs", ErrInvalidDocument)
	}
	return nil
}

func v2SessionListItem(document v2Document) V2SessionListItem {
	active := make([]sessionRuntime.RunID, 0)
	for _, run := range document.Runs {
		if !run.State.Terminal() {
			active = append(active, run.ID)
		}
	}
	return V2SessionListItem{
		ID:           document.Session.ID,
		Revision:     document.Session.Revision,
		Title:        document.Session.Title,
		CreatedAt:    document.Session.CreatedAt,
		ModifiedAt:   document.Session.UpdatedAt,
		RunCount:     len(document.Runs),
		ActiveRunIDs: active,
	}
}

func pageV2Sessions(
	items []V2SessionListItem,
	token string,
	pageSize int,
) (V2SessionPage, error) {
	start := 0
	if token != "" {
		value, err := strconv.Atoi(token)
		if err != nil || value < 0 || value > len(items) {
			return V2SessionPage{}, ErrInvalidDocument
		}
		start = value
	}
	if pageSize <= 0 {
		pageSize = defaultPageSize
	}
	if pageSize > maxPageSize {
		pageSize = maxPageSize
	}
	end := min(start+pageSize, len(items))
	next := ""
	if end < len(items) {
		next = strconv.Itoa(end)
	}
	return V2SessionPage{
		Items:         append([]V2SessionListItem(nil), items[start:end]...),
		NextPageToken: next,
	}, nil
}

func v2DocumentMatches(
	session sessionRuntime.Session,
	query string,
) bool {
	if strings.Contains(strings.ToLower(session.Title), query) {
		return true
	}
	for _, message := range session.Transcript {
		if strings.Contains(strings.ToLower(message.Text), query) {
			return true
		}
	}
	return false
}

func viewRuns(
	view sessionRuntime.RuntimeCheckpointView,
) []sessionRuntime.Run {
	if view.Run == nil {
		return nil
	}
	return []sessionRuntime.Run{*view.Run}
}

func mergeV2Run(
	runs *[]sessionRuntime.Run,
	incoming sessionRuntime.Run,
) {
	for index := range *runs {
		current := (*runs)[index]
		if current.ID != incoming.ID {
			continue
		}
		if incoming.Revision > current.Revision ||
			(incoming.Revision == current.Revision &&
				incoming.UpdatedAt.After(current.UpdatedAt)) {
			(*runs)[index] = incoming
		}
		return
	}
	*runs = append(*runs, incoming)
}

func reconcileV2RunAssociations(
	session *sessionRuntime.Session,
	runs []sessionRuntime.Run,
) {
	if session == nil {
		return
	}

	available := make(map[sessionRuntime.RunID]struct{}, len(runs))
	for _, run := range runs {
		available[run.ID] = struct{}{}
	}

	output := make([]sessionRuntime.RunID, 0, len(runs))
	for _, runID := range session.RunIDs {
		if _, found := available[runID]; !found {
			continue
		}
		output = append(output, runID)
		delete(available, runID)
	}
	for _, run := range runs {
		if _, found := available[run.ID]; !found {
			continue
		}
		output = append(output, run.ID)
		delete(available, run.ID)
	}
	session.RunIDs = output
}

func orderedV2Runs(document v2Document) []sessionRuntime.Run {
	byID := make(map[sessionRuntime.RunID]sessionRuntime.Run, len(document.Runs))
	for _, run := range document.Runs {
		byID[run.ID] = run
	}
	output := make([]sessionRuntime.Run, 0, len(document.Runs))
	for _, id := range document.Session.RunIDs {
		if run, found := byID[id]; found {
			output = append(output, run)
			delete(byID, id)
		}
	}
	// Keep restore resilient if a document written by an interrupted older
	// compatibility build has runs that are absent from Session.RunIDs.
	for _, run := range document.Runs {
		if _, found := byID[run.ID]; !found {
			continue
		}
		output = append(output, run)
		delete(byID, run.ID)
	}
	return output
}

func projectV2Session(value sessionRuntime.Session) sessionRuntime.Session {
	output := jsonutil.CloneJSONInValue(value)
	output.Transcript = projectV2Transcript(output.Transcript)
	return output
}

func projectV2Run(value sessionRuntime.Run) sessionRuntime.Run {
	output := jsonutil.CloneJSONInValue(value)
	output.SkillSession.ID = ""
	output.SkillSession.EstablishedGeneration = 0
	output.Continuation.Metadata = nil

	for index := range output.ToolCalls {
		call := &output.ToolCalls[index]
		call.Authorization = nil
		call.Results = projectV2ToolResults(call.Results)
	}
	for index := range output.ModelOperations {
		operation := &output.ModelOperations[index]
		operation.Preparation.Private = nil
		operation.Metadata = nil
		operation.RuntimeMetadata = nil
		operation.Request.History = projectV2Transcript(
			operation.Request.History,
		)
		operation.Request.Current = projectV2TranscriptMessage(
			operation.Request.Current,
		)
	}
	for index := range output.Apps {
		output.Apps[index].Route = nil
	}
	return output
}

func projectV2Transcript(
	values []sessionRuntime.TranscriptMessage,
) []sessionRuntime.TranscriptMessage {
	if len(values) == 0 {
		return nil
	}
	output := make([]sessionRuntime.TranscriptMessage, len(values))
	for index := range values {
		output[index] = projectV2TranscriptMessage(values[index])
	}
	return output
}

func projectV2TranscriptMessage(
	value sessionRuntime.TranscriptMessage,
) sessionRuntime.TranscriptMessage {
	output := value
	output.ProtocolInputs = nil
	output.AttachmentsHydrated = false
	output.Metadata = nil
	output.RuntimeMetadata = nil
	output.ToolResults = projectV2ToolResults(output.ToolResults)
	return output
}

func projectV2ToolResults(
	values []sessionRuntime.ToolResult,
) []sessionRuntime.ToolResult {
	if len(values) == 0 {
		return nil
	}
	output := make([]sessionRuntime.ToolResult, len(values))
	for index := range values {
		output[index] = values[index]
		output[index].Structured = nil
		output[index].App = nil
	}
	return output
}

func cloneV2Outcome(
	value *sessionRuntime.RunOutcome,
) *sessionRuntime.RunOutcome {
	if value == nil {
		return nil
	}
	output := *value
	return &output
}
