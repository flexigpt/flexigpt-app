package attachment

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"
)

var (
	ErrAttachmentSnapshotNotFound      = errors.New("attachment snapshot was not found")
	ErrAttachmentRepresentationMissing = errors.New("attachment representation is unavailable")
	ErrAttachmentOriginalUnavailable   = errors.New("attachment original source is unavailable")
)

type (
	AttachmentSnapshotID string
	AttachmentID         string
)

// AttachmentStorageOwner is an opaque placement hint. Attachment Runtime
// does not interpret session or message identity. Store implementations use
// this value only to select durable storage placement.
type AttachmentStorageOwner struct {
	Namespace string    `json:"namespace"`
	ParentID  string    `json:"parentID"`
	ItemID    string    `json:"itemID"`
	CreatedAt time.Time `json:"createdAt"`
}

func (v AttachmentStorageOwner) Validate() error {
	for name, value := range map[string]string{
		"namespace": v.Namespace,
		"parentID":  v.ParentID,
		"itemID":    v.ItemID,
	} {
		if err := validateAttachmentStoragePart(name, value); err != nil {
			return err
		}
	}
	if v.CreatedAt.IsZero() {
		return errors.New("attachment storage owner creation time is required")
	}
	return nil
}

func validateAttachmentStoragePart(name, value string) error {
	if strings.TrimSpace(value) == "" ||
		strings.TrimSpace(value) != value ||
		strings.ContainsAny(value, "\x00~/\\") {
		return fmt.Errorf("attachment storage owner %s is invalid", name)
	}
	return nil
}

// AttachmentHandle is the only attachment value stored by Session V3.
//
// It intentionally contains no file content, URL-fetched bytes, local path,
// or native resource. Label and mode are message-specific presentation and
// materialization selections.
type AttachmentHandle struct {
	AttachmentID AttachmentID               `json:"attachmentID"`
	SnapshotID   AttachmentSnapshotID       `json:"snapshotID"`
	Label        string                     `json:"label,omitempty"`
	Mode         AttachmentContentBlockMode `json:"mode"`
	Kind         AttachmentKind             `json:"kind,omitempty"`
	Digest       string                     `json:"digest,omitempty"`
}

func (v AttachmentHandle) Validate() error {
	if strings.TrimSpace(string(v.AttachmentID)) == "" {
		return errors.New("attachment handle attachment id is required")
	}
	if strings.TrimSpace(string(v.SnapshotID)) == "" {
		return errors.New("attachment handle snapshot id is required")
	}
	if strings.TrimSpace(string(v.Mode)) == "" {
		return errors.New("attachment handle mode is required")
	}
	if strings.ContainsRune(v.Label, 0) || strings.ContainsRune(v.Digest, 0) {
		return errors.New("attachment handle contains nul")
	}
	return nil
}

type AttachmentRepresentationState string

const (
	AttachmentRepresentationCaptured    AttachmentRepresentationState = "captured"
	AttachmentRepresentationUnavailable AttachmentRepresentationState = "unavailable"
)

// AttachmentRepresentation records one captured provider-neutral form of one
// source. A representation is immutable after StoreSnapshot succeeds.
type AttachmentRepresentation struct {
	Mode    AttachmentContentBlockMode    `json:"mode"`
	Block   ContentBlock                  `json:"block"`
	Digest  string                        `json:"digest,omitempty"`
	State   AttachmentRepresentationState `json:"state"`
	Failure string                        `json:"failure,omitempty"`
}

func (v AttachmentRepresentation) Validate() error {
	if strings.TrimSpace(string(v.Mode)) == "" {
		return errors.New("attachment representation mode is required")
	}
	switch v.State {
	case AttachmentRepresentationCaptured:
		return validateCapturedContentBlock(v.Block)
	case AttachmentRepresentationUnavailable:
		if strings.TrimSpace(v.Failure) == "" {
			return errors.New("unavailable attachment representation has no failure")
		}
		return nil
	default:
		return errors.New("attachment representation state is invalid")
	}
}

func validateCapturedContentBlock(value ContentBlock) error {
	switch value.Kind {
	case ContentBlockText:
		if value.Text == nil {
			return errors.New("captured text attachment representation has no text")
		}
	case ContentBlockImage, ContentBlockFile:
		hasData := value.Base64Data != nil &&
			strings.TrimSpace(*value.Base64Data) != ""
		hasURL := value.URL != nil && strings.TrimSpace(*value.URL) != ""
		if !hasData && !hasURL {
			return errors.New("captured binary attachment representation has no data or url")
		}
	default:
		return errors.New("captured attachment representation kind is invalid")
	}
	return nil
}

// DirectoryAttachmentSnapshot preserves directory identity and bounded scan
// facts. Children are independently immutable attachment instances.
type DirectoryAttachmentSnapshot struct {
	Root             AttachmentReference     `json:"root"`
	Children         []AttachmentHandle      `json:"children"`
	ScannedFileCount int                     `json:"scannedFileCount"`
	TotalSize        int64                   `json:"totalSize"`
	HasMore          bool                    `json:"hasMore,omitempty"`
	OverflowDirs     []DirectoryOverflowInfo `json:"overflowDirs,omitempty"`
}

func (v DirectoryAttachmentSnapshot) Validate() error {
	if v.Root.Kind != AttachmentReferenceDirectory {
		return errors.New("directory snapshot root is not a directory reference")
	}
	if err := v.Root.Validate(); err != nil {
		return err
	}
	if v.ScannedFileCount != len(v.Children) || v.ScannedFileCount < 0 {
		return errors.New("directory snapshot child count is invalid")
	}
	if v.TotalSize < 0 {
		return errors.New("directory snapshot total size is invalid")
	}
	for _, child := range v.Children {
		if err := child.Validate(); err != nil {
			return err
		}
	}
	return nil
}

// AttachmentSnapshot retains source provenance and every captured mode for one
// message attachment instance.
type AttachmentSnapshot struct {
	ID              AttachmentSnapshotID         `json:"id"`
	CreatedAt       time.Time                    `json:"createdAt"`
	Reference       AttachmentReference          `json:"reference"`
	Representations []AttachmentRepresentation   `json:"representations,omitempty"`
	Directory       *DirectoryAttachmentSnapshot `json:"directory,omitempty"`
}

func (v AttachmentSnapshot) Validate() error {
	if strings.TrimSpace(string(v.ID)) == "" {
		return errors.New("attachment snapshot id is required")
	}
	if v.CreatedAt.IsZero() {
		return errors.New("attachment snapshot creation time is required")
	}
	if err := v.Reference.Validate(); err != nil {
		return err
	}

	if v.Directory != nil {
		if len(v.Representations) != 0 {
			return errors.New("directory attachment snapshot has ordinary representations")
		}
		return v.Directory.Validate()
	}

	if len(v.Representations) == 0 {
		return errors.New("attachment snapshot has no representations")
	}

	seen := make(map[AttachmentContentBlockMode]struct{}, len(v.Representations))
	for _, representation := range v.Representations {
		if err := representation.Validate(); err != nil {
			return err
		}
		if _, found := seen[representation.Mode]; found {
			return errors.New("attachment snapshot representation mode is duplicated")
		}
		seen[representation.Mode] = struct{}{}
	}
	return nil
}

// SnapshotStore is the persistence port implemented by the canonical Session
// Store. The attachment package does not import mapstore.
type SnapshotStore interface {
	StoreSnapshot(
		ctx context.Context,
		owner AttachmentStorageOwner,
		snapshot AttachmentSnapshot,
	) (AttachmentHandle, error)

	LoadSnapshot(
		ctx context.Context,
		handle AttachmentHandle,
	) (AttachmentSnapshot, error)

	HasSnapshot(
		ctx context.Context,
		handle AttachmentHandle,
	) (bool, error)
}

type AttachmentSourceState string

const (
	AttachmentSourceStateOriginal   AttachmentSourceState = "original"
	AttachmentSourceStateChanged    AttachmentSourceState = "changed"
	AttachmentSourceStateMissing    AttachmentSourceState = "missing"
	AttachmentSourceStateUnreadable AttachmentSourceState = "unreadable"
)

func (v AttachmentReference) Validate() error {
	return validateAttachmentReference(v, 0)
}

func validateAttachmentReference(
	value AttachmentReference,
	depth int,
) error {
	if depth > 32 {
		return errors.New("attachment reference nesting exceeds the limit")
	}
	if value.Handle != nil {
		if err := value.Handle.Validate(); err != nil {
			return err
		}
	}

	switch value.Kind {
	case AttachmentReferenceFile:
		if value.File == nil || value.Image != nil || value.URL != nil ||
			value.Generic != nil || value.Directory != nil {
			return errors.New("file attachment reference is invalid")
		}
		return validateLocalAttachmentReference(*value.File)

	case AttachmentReferenceImage:
		if value.Image == nil || value.File != nil || value.URL != nil ||
			value.Generic != nil || value.Directory != nil {
			return errors.New("image attachment reference is invalid")
		}
		return validateLocalAttachmentReference(*value.Image)

	case AttachmentReferenceURL:
		if value.URL == nil || value.File != nil || value.Image != nil ||
			value.Generic != nil || value.Directory != nil {
			return errors.New("url attachment reference is invalid")
		}
		parsed, err := url.Parse(value.URL.URL)
		if err != nil ||
			parsed.User != nil ||
			parsed.Hostname() == "" ||
			(parsed.Scheme != "http" && parsed.Scheme != "https") {
			return errors.New("attachment url reference is invalid")
		}
		return nil

	case AttachmentReferenceGeneric:
		if value.Generic == nil || value.File != nil || value.Image != nil ||
			value.URL != nil || value.Directory != nil {
			return errors.New("generic attachment reference is invalid")
		}
		if strings.TrimSpace(value.Generic.Handle) == "" {
			return errors.New("generic attachment reference handle is required")
		}
		return nil

	case AttachmentReferenceDirectory:
		if value.Directory == nil || value.File != nil || value.Image != nil ||
			value.URL != nil || value.Generic != nil {
			return errors.New("directory attachment reference is invalid")
		}
		if strings.TrimSpace(value.Directory.Path) == "" {
			return errors.New("directory attachment reference path is required")
		}
		if value.Directory.ScannedFileCount < 0 ||
			value.Directory.TotalSize < 0 {
			return errors.New("directory attachment reference scan facts are invalid")
		}
		for _, child := range value.Directory.Expanded {
			if err := validateAttachmentReference(child, depth+1); err != nil {
				return err
			}
		}
		return nil

	default:
		return errors.New("attachment reference kind is invalid")
	}
}

func validateLocalAttachmentReference(value LocalAttachmentReference) error {
	if strings.TrimSpace(value.Path) == "" || value.IsDirectory ||
		value.Size < 0 || value.OriginalSize < 0 {
		return errors.New("local attachment reference is invalid")
	}
	return nil
}
