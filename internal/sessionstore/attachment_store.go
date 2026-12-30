package sessionstore

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/uuidutil"
	"github.com/flexigpt/mapstore-go"
	"github.com/flexigpt/mapstore-go/jsonencdec"
)

const (
	attachmentDirectory = "attachments"
	attachmentExtension = ".attachment.json"
	attachmentSeparator = "--"
	attachmentIDPartSep = "~"
)

const maximumAttachmentSnapshotCacheBytes = 64 << 20

type attachmentSnapshotRecord struct {
	SchemaVersion string                                   `json:"schemaVersion"`
	Owner         attachmentRuntime.AttachmentStorageOwner `json:"owner"`
	Handle        attachmentRuntime.AttachmentHandle       `json:"handle"`
	Snapshot      attachmentRuntime.AttachmentSnapshot     `json:"snapshot"`
}

type attachmentSnapshotCacheEntry struct {
	record attachmentSnapshotRecord
	bytes  int
	tick   uint64
}

// cachedAttachmentRecordLocked returns an immutable record retained only in
// process memory. Store.mu must be held.
func (s *Store) cachedAttachmentRecordLocked(
	handle attachmentRuntime.AttachmentHandle,
) (attachmentSnapshotRecord, bool) {
	if s == nil || s.attachmentSnapshotCache == nil {
		return attachmentSnapshotRecord{}, false
	}
	key := attachmentSnapshotRecordKey(handle)
	entry, found := s.attachmentSnapshotCache[key]
	if !found {
		return attachmentSnapshotRecord{}, false
	}
	s.attachmentSnapshotCacheTick++
	entry.tick = s.attachmentSnapshotCacheTick
	s.attachmentSnapshotCache[key] = entry
	return entry.record, true
}

// cacheAttachmentRecordLocked retains a detached snapshot record up to a
// bounded byte budget. A cold miss can read from the immutable attachment
// store again; the original file or URL is never reread.
func (s *Store) cacheAttachmentRecordLocked(
	record attachmentSnapshotRecord,
) {
	if s == nil {
		return
	}
	raw, err := jsonutil.EncodeCanonical(record.Snapshot)
	if err != nil || len(raw) == 0 ||
		len(raw) > maximumAttachmentSnapshotCacheBytes {
		return
	}
	if s.attachmentSnapshotCache == nil {
		s.attachmentSnapshotCache = make(
			map[string]attachmentSnapshotCacheEntry,
		)
	}

	key := attachmentSnapshotRecordKey(record.Handle)
	if previous, found := s.attachmentSnapshotCache[key]; found {
		s.attachmentSnapshotCacheBytes -= previous.bytes
	}
	for s.attachmentSnapshotCacheBytes+len(raw) >
		maximumAttachmentSnapshotCacheBytes &&
		len(s.attachmentSnapshotCache) != 0 {
		var (
			oldestKey  string
			oldestTick uint64
		)
		for currentKey, current := range s.attachmentSnapshotCache {
			if oldestKey == "" || current.tick < oldestTick {
				oldestKey = currentKey
				oldestTick = current.tick
			}
		}
		removed := s.attachmentSnapshotCache[oldestKey]
		delete(s.attachmentSnapshotCache, oldestKey)
		s.attachmentSnapshotCacheBytes -= removed.bytes
	}

	s.attachmentSnapshotCacheTick++
	s.attachmentSnapshotCache[key] = attachmentSnapshotCacheEntry{
		record: jsonutil.CloneJSONInValue(record),
		bytes:  len(raw),
		tick:   s.attachmentSnapshotCacheTick,
	}
	s.attachmentSnapshotCacheBytes += len(raw)
}

// AttachmentPartitionProvider maps an encoded attachment instance identity to:
//
//	<month>/<session-id>/<message-id>
//
// AttachmentHandle contains the opaque attachment ID, so LoadSnapshot can
// deterministically reconstruct this same mapstore file key without a second
// attachment index collection.
type AttachmentPartitionProvider struct{}

// GetPartitionDir implements mapstore.PartitionProvider. It returns a
// relative directory below attachments/.
func (AttachmentPartitionProvider) GetPartitionDir(
	key mapstore.FileKey,
) (string, error) {
	parts, err := attachmentLocatorFromFileName(key.FileName)
	if err != nil {
		return "", err
	}
	return filepath.Join(parts.month, parts.parentID, parts.itemID), nil
}

// ListPartitions returns every message-level attachment partition. Mapstore
// calls this method to enumerate files during listing and cache rebuilds.
//
// The standard MonthPartitionProvider lists one directory level. Attachment
// records deliberately use three levels: month, session, and message. This
// provider therefore enumerates leaf partitions itself.
func (AttachmentPartitionProvider) ListPartitions(
	baseDir string,
	sortOrder string,
	pageToken string,
	pageSize int,
) (partitions []string, nextPageToken string, err error) {
	partitions, err = attachmentPartitionDirectories(baseDir)
	if err != nil {
		return nil, "", err
	}

	switch strings.ToLower(sortOrder) {
	case mapstore.SortOrderAscending:
		sort.Strings(partitions)
	case mapstore.SortOrderDescending:
		sort.Sort(sort.Reverse(sort.StringSlice(partitions)))
	default:
		return nil, "", fmt.Errorf(
			"invalid attachment partition sort order %q",
			sortOrder,
		)
	}

	if pageSize < 1 {
		return nil, "", errors.New(
			"attachment partition page size must be positive",
		)
	}

	start := 0
	if pageToken != "" {
		raw, err := base64.StdEncoding.DecodeString(pageToken)
		if err != nil {
			return nil, "", fmt.Errorf(
				"decode attachment partition page token: %w",
				err,
			)
		}
		if err := jsonutil.DecodeCanonicalInto(raw, &start); err != nil {
			return nil, "", fmt.Errorf(
				"decode attachment partition cursor: %w",
				err,
			)
		}
		if start < 0 || start > len(partitions) {
			return nil, "", errors.New(
				"attachment partition cursor is outside the result set",
			)
		}
	}

	end := min(start+pageSize, len(partitions))

	next := ""
	if end < len(partitions) {
		raw, err := jsonutil.EncodeCanonical(end)
		if err != nil {
			return nil, "", err
		}
		next = base64.StdEncoding.EncodeToString(raw)
	}

	return partitions[start:end], next, nil
}

func attachmentPartitionDirectories(baseDir string) ([]string, error) {
	months, err := os.ReadDir(baseDir)
	if err != nil {
		return nil, fmt.Errorf(
			"read attachment partition base directory: %w",
			err,
		)
	}

	output := make([]string, 0)
	for _, month := range months {
		if !month.IsDir() {
			continue
		}
		if _, err := time.Parse("2006-01", month.Name()); err != nil {
			continue
		}

		sessions, err := os.ReadDir(filepath.Join(baseDir, month.Name()))
		if err != nil {
			return nil, fmt.Errorf(
				"read attachment month partition %q: %w",
				month.Name(),
				err,
			)
		}
		for _, session := range sessions {
			if !session.IsDir() {
				continue
			}

			messages, err := os.ReadDir(
				filepath.Join(baseDir, month.Name(), session.Name()),
			)
			if err != nil {
				return nil, fmt.Errorf(
					"read attachment session partition %q/%q: %w",
					month.Name(),
					session.Name(),
					err,
				)
			}
			for _, message := range messages {
				if !message.IsDir() {
					continue
				}
				output = append(
					output,
					filepath.Join(
						month.Name(),
						session.Name(),
						message.Name(),
					),
				)
			}
		}
	}
	return output, nil
}

type attachmentLocator struct {
	month     string
	namespace string
	parentID  string
	itemID    string
	nonce     string
}

func attachmentLocatorFromFileName(
	filename string,
) (attachmentLocator, error) {
	base := filepath.Base(filename)
	base = strings.TrimSuffix(base, attachmentExtension)
	attachmentID, _, found := strings.Cut(base, attachmentSeparator)
	if !found {
		return attachmentLocator{}, errors.New("attachment file key is invalid")
	}
	parts := strings.Split(attachmentID, attachmentIDPartSep)
	if len(parts) != 5 {
		return attachmentLocator{}, errors.New("attachment file key has invalid identity parts")
	}
	if _, err := time.Parse("2006-01", parts[0]); err != nil {
		return attachmentLocator{}, errors.New("attachment file key has invalid month")
	}
	for _, value := range parts {
		if strings.TrimSpace(value) == "" ||
			strings.ContainsAny(value, "\x00/\\") {
			return attachmentLocator{}, errors.New("attachment file key contains invalid identity")
		}
	}
	return attachmentLocator{
		month:     parts[0],
		namespace: parts[1],
		parentID:  parts[2],
		itemID:    parts[3],
		nonce:     parts[4],
	}, nil
}

func attachmentHandleFileName(
	handle attachmentRuntime.AttachmentHandle,
) (string, error) {
	if err := handle.Validate(); err != nil {
		return "", err
	}
	return attachmentHandleFileNameUnchecked(handle)
}

// attachmentHandleFileNameUnchecked is for paths that already validated every
// requested handle at the public boundary. It still validates filename-safe
// identity components before a MapDirectoryStore request is constructed.
func attachmentHandleFileNameUnchecked(
	handle attachmentRuntime.AttachmentHandle,
) (string, error) {
	if _, err := attachmentLocatorFromAttachmentID(handle.AttachmentID); err != nil {
		return "", err
	}
	if strings.ContainsAny(string(handle.SnapshotID), "\x00/\\") {
		return "", errors.New("attachment snapshot id is invalid")
	}

	return string(handle.AttachmentID) +
		attachmentSeparator +
		string(handle.SnapshotID) +
		attachmentExtension, nil
}

func attachmentLocatorFromAttachmentID(
	id attachmentRuntime.AttachmentID,
) (attachmentLocator, error) {
	return attachmentLocatorFromFileName(
		string(id) + attachmentSeparator + "placeholder" + attachmentExtension,
	)
}

func attachmentIDForOwner(
	owner attachmentRuntime.AttachmentStorageOwner,
) attachmentRuntime.AttachmentID {
	return attachmentRuntime.AttachmentID(strings.Join([]string{
		owner.CreatedAt.UTC().Format("2006-01"),
		owner.Namespace,
		owner.ParentID,
		owner.ItemID,
		uuidutil.NewUUIDv7(),
	}, attachmentIDPartSep))
}

func (s *Store) StoreSnapshot(
	_ context.Context,
	owner attachmentRuntime.AttachmentStorageOwner,
	snapshot attachmentRuntime.AttachmentSnapshot,
) (attachmentRuntime.AttachmentHandle, error) {
	if err := owner.Validate(); err != nil {
		return attachmentRuntime.AttachmentHandle{}, err
	}
	if snapshot.ID == "" {
		snapshot.ID = attachmentRuntime.AttachmentSnapshotID(uuidutil.NewUUIDv7())
	}
	if snapshot.CreatedAt.IsZero() {
		snapshot.CreatedAt = time.Now().UTC()
	}
	if err := snapshot.Validate(); err != nil {
		return attachmentRuntime.AttachmentHandle{}, err
	}
	if err := s.lock(); err != nil {
		return attachmentRuntime.AttachmentHandle{}, err
	}
	defer s.mu.Unlock()

	mode := attachmentRuntime.AttachmentContentBlockMode(snapshot.Reference.Mode)
	if mode == "" && len(snapshot.Representations) != 0 {
		mode = snapshot.Representations[0].Mode
	}
	if mode == "" {
		mode = attachmentRuntime.AttachmentContentBlockModeText
	}

	handle := attachmentRuntime.AttachmentHandle{
		AttachmentID: attachmentIDForOwner(owner),
		SnapshotID:   snapshot.ID,
		Mode:         mode,
	}
	attachmentRuntime.PopulateHandlePresentation(&handle, snapshot.Reference)
	if err := handle.Validate(); err != nil {
		return attachmentRuntime.AttachmentHandle{}, err
	}

	record := attachmentSnapshotRecord{
		SchemaVersion: basesession.SchemaVersion,
		Owner:         owner,
		Handle:        handle,
		Snapshot:      snapshot,
	}
	if err := s.writeAttachmentRecord(record); err != nil {
		return attachmentRuntime.AttachmentHandle{}, err
	}
	s.cacheAttachmentRecordLocked(record)
	return handle, nil
}

func (s *Store) LoadSnapshot(
	_ context.Context,
	handle attachmentRuntime.AttachmentHandle,
) (attachmentRuntime.AttachmentSnapshot, error) {
	if err := handle.Validate(); err != nil {
		return attachmentRuntime.AttachmentSnapshot{}, err
	}
	if err := s.lock(); err != nil {
		return attachmentRuntime.AttachmentSnapshot{}, err
	}
	defer s.mu.Unlock()

	record, err := s.readAttachmentRecord(handle)
	if err != nil {
		return attachmentRuntime.AttachmentSnapshot{}, err
	}
	return jsonutil.CloneJSONInValue(record.Snapshot), nil
}

// LoadSnapshots loads all requested immutable attachment snapshots while
// holding one Store lock and enumerating attachment records once. This avoids
// the previous O(handles × attachment-directory-listing) preparation path.
func (s *Store) LoadSnapshots(
	ctx context.Context,
	handles []attachmentRuntime.AttachmentHandle,
) ([]attachmentRuntime.AttachmentSnapshot, error) {
	if len(handles) == 0 {
		return nil, nil
	}
	if err := s.lock(); err != nil {
		return nil, err
	}
	defer s.mu.Unlock()
	return s.loadSnapshotsLocked(ctx, handles)
}

func (s *Store) loadSnapshotsLocked(
	ctx context.Context,
	handles []attachmentRuntime.AttachmentHandle,
) ([]attachmentRuntime.AttachmentSnapshot, error) {
	records, err := s.loadAttachmentRecordsLocked(ctx, handles, true, false)
	if err != nil {
		return nil, err
	}

	output := make(
		[]attachmentRuntime.AttachmentSnapshot,
		0,
		len(handles),
	)
	for _, handle := range handles {
		record, found := records[attachmentSnapshotRecordKey(handle)]
		if !found {
			return nil, attachmentRuntime.ErrAttachmentSnapshotNotFound
		}
		output = append(
			output,
			jsonutil.CloneJSONInValue(record.Snapshot),
		)
	}
	return output, nil
}

// loadAttachmentRecordsLocked loads each requested immutable record by its
// deterministic file key. Callers must hold Store.mu. Strict callers receive
// the first missing or unreadable record; presentation hydration can safely
// skip one damaged historical snapshot.
func (s *Store) loadAttachmentRecordsLocked(
	ctx context.Context,
	handles []attachmentRuntime.AttachmentHandle,
	strict bool,
	handlesValidated bool,
) (map[string]attachmentSnapshotRecord, error) {
	if s.attachments == nil {
		return nil, ErrStoreClosed
	}

	filenameForHandle := attachmentHandleFileName
	if handlesValidated {
		filenameForHandle = attachmentHandleFileNameUnchecked
	}

	records := make(map[string]attachmentSnapshotRecord, len(handles))
	seen := make(map[string]struct{}, len(handles))
	for _, handle := range handles {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		key := attachmentSnapshotRecordKey(handle)
		if _, duplicate := seen[key]; duplicate {
			continue
		}
		seen[key] = struct{}{}

		if record, found := s.cachedAttachmentRecordLocked(handle); found {
			records[key] = record
			continue
		}

		filename, filenameErr := filenameForHandle(handle)
		if filenameErr != nil {
			if strict {
				return nil, filenameErr
			}
			continue
		}
		data, found, readErr := getExactStoreFileData(
			s.attachments,
			filename,
			string(handle.AttachmentID),
		)
		if readErr != nil {
			if strict {
				return nil, readErr
			}
			continue
		}
		if !found {
			if strict {
				return nil, attachmentRuntime.ErrAttachmentSnapshotNotFound
			}
			continue
		}

		record, decodeErr := decodeAttachmentSnapshotRecord(handle, data)
		if decodeErr != nil {
			if strict {
				return nil, decodeErr
			}
			continue
		}
		s.cacheAttachmentRecordLocked(record)
		records[key] = record
	}
	return records, nil
}

func attachmentSnapshotRecordKey(
	handle attachmentRuntime.AttachmentHandle,
) string {
	return string(handle.AttachmentID) + "\x00" +
		string(handle.SnapshotID)
}

func (s *Store) HasSnapshot(
	_ context.Context,
	handle attachmentRuntime.AttachmentHandle,
) (bool, error) {
	if err := handle.Validate(); err != nil {
		return false, err
	}
	if err := s.lock(); err != nil {
		return false, err
	}
	defer s.mu.Unlock()

	if _, found := s.cachedAttachmentRecordLocked(handle); found {
		return true, nil
	}
	filename, err := attachmentHandleFileName(handle)
	if err != nil {
		return false, err
	}
	_, found, err := getExactStoreFileData(
		s.attachments,
		filename,
		string(handle.AttachmentID),
	)
	return found, err
}

func (s *Store) writeAttachmentRecord(
	record attachmentSnapshotRecord,
) error {
	if s.attachments == nil {
		return ErrStoreClosed
	}
	if record.SchemaVersion != basesession.SchemaVersion {
		return fmt.Errorf("%w: attachment record schema is invalid", ErrInvalidDocument)
	}
	locator, err := attachmentLocatorFromAttachmentID(record.Handle.AttachmentID)
	if err != nil {
		return err
	}
	if locator.namespace != record.Owner.Namespace ||
		locator.parentID != record.Owner.ParentID ||
		locator.itemID != record.Owner.ItemID ||
		locator.month != record.Owner.CreatedAt.UTC().Format("2006-01") {
		return fmt.Errorf("%w: attachment owner differs from handle location", ErrInvalidDocument)
	}

	filename, err := attachmentHandleFileName(record.Handle)
	if err != nil {
		return err
	}
	data, err := jsonencdec.StructWithJSONTagsToMap(&record)
	if err != nil {
		return err
	}
	return s.attachments.SetFileData(
		mapstore.FileKey{FileName: filename},
		data,
	)
}

func (s *Store) readAttachmentRecord(
	handle attachmentRuntime.AttachmentHandle,
) (attachmentSnapshotRecord, error) {
	if s.attachments == nil {
		return attachmentSnapshotRecord{}, ErrStoreClosed
	}
	if record, found := s.cachedAttachmentRecordLocked(handle); found {
		return record, nil
	}

	filename, err := attachmentHandleFileNameUnchecked(handle)
	if err != nil {
		return attachmentSnapshotRecord{}, err
	}
	data, found, err := getExactStoreFileData(
		s.attachments,
		filename,
		string(handle.AttachmentID),
	)
	if err != nil || !found {
		if err != nil {
			return attachmentSnapshotRecord{}, err
		}
		return attachmentSnapshotRecord{}, err
	}
	if !found {
		return attachmentSnapshotRecord{}, attachmentRuntime.ErrAttachmentSnapshotNotFound
	}
	record, err := decodeAttachmentSnapshotRecord(handle, data)
	if err != nil {
		return attachmentSnapshotRecord{}, err
	}
	s.cacheAttachmentRecordLocked(record)
	return record, nil
}

func decodeAttachmentSnapshotRecord(
	handle attachmentRuntime.AttachmentHandle,
	data map[string]any,
) (attachmentSnapshotRecord, error) {
	if err := handle.Validate(); err != nil {
		return attachmentSnapshotRecord{}, err
	}
	raw, err := jsonutil.EncodeCanonical(data)
	if err != nil {
		return attachmentSnapshotRecord{}, err
	}

	var record attachmentSnapshotRecord
	if err := jsonutil.DecodeCanonicalInto(raw, &record); err != nil {
		return attachmentSnapshotRecord{}, err
	}
	if record.SchemaVersion != basesession.SchemaVersion ||
		record.Handle.AttachmentID != handle.AttachmentID ||
		record.Handle.SnapshotID != handle.SnapshotID ||
		record.Snapshot.ID != handle.SnapshotID {
		return attachmentSnapshotRecord{}, fmt.Errorf(
			"%w: attachment record identity mismatch",
			ErrInvalidDocument,
		)
	}

	if err := record.Owner.Validate(); err != nil {
		return attachmentSnapshotRecord{}, err
	}
	if err := record.Snapshot.Validate(); err != nil {
		return attachmentSnapshotRecord{}, err
	}
	return record, nil
}

// hydrateBaseAttachmentPresentations fills display-only attachment source
// facts from their immutable snapshots. It intentionally ignores a missing or
// unreadable snapshot so a historical session remains readable even if its
// attachment payload was removed outside this store. Callers hold Store.mu.
//
// It batches every missing presentation across all supplied sessions. The old
// path called readAttachmentRecord for each handle, which caused repeated
// attachment-directory enumeration during recovery and historical hydration.
func (s *Store) hydrateBaseAttachmentPresentations(
	values ...*basesession.Session,
) {
	if s == nil || len(values) == 0 {
		return
	}

	handles := make([]attachmentRuntime.AttachmentHandle, 0)
	targets := make(map[string][]*attachmentRuntime.AttachmentHandle)
	addHandle := func(handle *attachmentRuntime.AttachmentHandle) {
		if handle == nil || !attachmentHandleNeedsPresentation(*handle) {
			return
		}

		key := attachmentSnapshotRecordKey(*handle)
		if _, found := targets[key]; !found {
			handles = append(handles, *handle)
		}
		targets[key] = append(targets[key], handle)
	}
	hydrateHandles := func(handles []attachmentRuntime.AttachmentHandle) {
		for index := range handles {
			addHandle(&handles[index])
		}
	}
	hydrateMessage := func(message *basesession.ConversationMessage) {
		if message != nil {
			hydrateHandles(message.Attachments)
		}
	}

	for _, value := range values {
		if value == nil {
			continue
		}

		for index := range value.Conversation.Messages {
			hydrateMessage(&value.Conversation.Messages[index])
		}
		for turnIndex := range value.Turns {
			turn := &value.Turns[turnIndex]
			hydrateHandles(turn.Continuation.Attachments)
			for messageIndex := range turn.Transcript {
				hydrateMessage(&turn.Transcript[messageIndex])
			}
			for operationIndex := range turn.ModelOperations {
				operation := &turn.ModelOperations[operationIndex]
				for messageIndex := range operation.History {
					hydrateMessage(&operation.History[messageIndex])
				}
				hydrateMessage(&operation.Current)
			}
		}
	}

	if len(handles) == 0 {
		return
	}

	records, err := s.loadAttachmentRecordsLocked(
		context.Background(),
		handles,
		false,
		false,
	)
	if err != nil {
		return
	}
	for key, targetHandles := range targets {
		record, found := records[key]
		if !found {
			continue
		}
		for _, handle := range targetHandles {
			attachmentRuntime.PopulateHandlePresentation(
				handle,
				record.Snapshot.Reference,
			)
		}
	}
}

func attachmentHandleNeedsPresentation(
	handle attachmentRuntime.AttachmentHandle,
) bool {
	switch handle.Kind {
	case attachmentRuntime.AttachmentFile, attachmentRuntime.AttachmentImage:
		return strings.TrimSpace(handle.Path) == "" ||
			!filepath.IsAbs(strings.TrimSpace(handle.Path)) ||
			strings.TrimSpace(handle.OrigPath) == "" ||
			!filepath.IsAbs(strings.TrimSpace(handle.OrigPath)) ||
			strings.TrimSpace(handle.Name) == ""
	case attachmentRuntime.AttachmentURL:
		return strings.TrimSpace(handle.URL) == ""
	default:
		return handle.Kind == ""
	}
}
