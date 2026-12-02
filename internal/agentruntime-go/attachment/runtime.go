package attachment

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/llmtoolsutil"
	"github.com/flexigpt/flexigpt-app/internal/uuidutil"
	"github.com/flexigpt/llmtools-go/fstool"
)

type Runtime struct {
	snapshots SnapshotStore
	now       func() time.Time
	newID     func() string
}

type RuntimeOption func(*Runtime)

func WithSnapshotClock(now func() time.Time) RuntimeOption {
	return func(runtime *Runtime) {
		if now != nil {
			runtime.now = now
		}
	}
}

func WithSnapshotIDGenerator(newID func() string) RuntimeOption {
	return func(runtime *Runtime) {
		if newID != nil {
			runtime.newID = newID
		}
	}
}

func NewRuntime(
	snapshots SnapshotStore,
	options ...RuntimeOption,
) (*Runtime, error) {
	if snapshots == nil {
		return nil, errors.New("attachment snapshot store is required")
	}

	output := &Runtime{
		snapshots: snapshots,
		now: func() time.Time {
			return time.Now().UTC()
		},
		newID: uuidutil.NewUUIDv7,
	}
	for _, option := range options {
		if option != nil {
			option(output)
		}
	}
	return output, nil
}

type AttachmentInspection struct {
	Reference      AttachmentReference          `json:"reference"`
	Label          string                       `json:"label,omitempty"`
	AvailableModes []AttachmentContentBlockMode `json:"availableModes,omitempty"`
	DefaultMode    AttachmentContentBlockMode   `json:"defaultMode"`
	MIMEType       string                       `json:"mimeType,omitempty"`
	DirectoryFiles []AttachmentReference        `json:"directoryFiles,omitempty"`
	OverflowDirs   []DirectoryOverflowInfo      `json:"overflowDirs,omitempty"`
	HasMore        bool                         `json:"hasMore,omitempty"`
	SourceState    AttachmentSourceState        `json:"sourceState"`
}

type CaptureOptions struct {
	Modes               []AttachmentContentBlockMode
	CaptureAllAvailable bool
}

type MaterializeOptions struct {
	Mode                   AttachmentContentBlockMode
	ValidateOriginalSource bool
}

type AttachmentUsePolicy string

const (
	AttachmentUseCapturedRepresentation AttachmentUsePolicy = "captured"
	AttachmentRefreshOriginalSource     AttachmentUsePolicy = "refreshOriginal"
	AttachmentRequireOriginalSource     AttachmentUsePolicy = "requireOriginal"
)

type AttachmentOverrideRequest struct {
	Mode   AttachmentContentBlockMode
	Policy AttachmentUsePolicy
}

func (r *Runtime) Inspect(
	ctx context.Context,
	reference AttachmentReference,
) (AttachmentInspection, error) {
	if r == nil {
		return AttachmentInspection{}, errors.New("attachment runtime is unavailable")
	}

	normalized, source, err := inspectAttachmentReference(ctx, reference)
	if err != nil {
		return AttachmentInspection{}, err
	}

	inspection := AttachmentInspection{
		Reference:      normalized,
		Label:          normalized.Label,
		DefaultMode:    AttachmentContentBlockMode(normalized.Mode),
		SourceState:    AttachmentSourceStateOriginal,
		AvailableModes: attachmentModes(normalized.AvailableModes),
	}
	if source != nil {
		switch {
		case source.FileRef != nil:
			inspection.MIMEType = source.FileRef.Name
		case source.ImageRef != nil:
			inspection.MIMEType = string(source.ImageRef.MIMEType)
		case source.URLRef != nil:
			inspection.MIMEType = source.URLRef.Normalized
		}
	}
	if normalized.Directory != nil {
		inspection.DirectoryFiles = append(
			[]AttachmentReference(nil),
			normalized.Directory.Expanded...,
		)
		inspection.OverflowDirs = append(
			[]DirectoryOverflowInfo(nil),
			normalized.Directory.OverflowDirs...,
		)
		inspection.HasMore = normalized.Directory.HasMore
	}
	return inspection, nil
}

func (r *Runtime) Capture(
	ctx context.Context,
	owner AttachmentStorageOwner,
	reference AttachmentReference,
	options CaptureOptions,
) (AttachmentHandle, error) {
	if r == nil || r.snapshots == nil {
		return AttachmentHandle{}, errors.New("attachment runtime is unavailable")
	}
	if err := owner.Validate(); err != nil {
		return AttachmentHandle{}, err
	}

	inspection, err := r.Inspect(ctx, reference)
	if err != nil {
		return AttachmentHandle{}, err
	}
	if inspection.Reference.Kind == AttachmentReferenceDirectory {
		return r.captureDirectory(ctx, owner, inspection, options)
	}
	return r.captureRegular(ctx, owner, inspection, options)
}

func (r *Runtime) Materialize(
	ctx context.Context,
	handle AttachmentHandle,
	options MaterializeOptions,
) (*ContentBlock, error) {
	blocks, err := r.MaterializeBlocks(ctx, []AttachmentHandle{handle}, options)
	if err != nil {
		return nil, err
	}
	if len(blocks) != 1 {
		return nil, fmt.Errorf(
			"attachment handle %q materialized %d content blocks",
			handle.AttachmentID,
			len(blocks),
		)
	}
	value := cloneCapturedContentBlock(blocks[0])
	return &value, nil
}

func (r *Runtime) MaterializeBlocks(
	ctx context.Context,
	handles []AttachmentHandle,
	options MaterializeOptions,
) ([]ContentBlock, error) {
	if r == nil || r.snapshots == nil {
		return nil, errors.New("attachment runtime is unavailable")
	}

	output := make([]ContentBlock, 0, len(handles))
	for _, handle := range handles {
		values, err := r.materializeHandle(ctx, handle, options)
		if err != nil {
			return nil, err
		}
		output = append(output, values...)
	}
	return output, nil
}

func (r *Runtime) Override(
	ctx context.Context,
	owner AttachmentStorageOwner,
	handle AttachmentHandle,
	request AttachmentOverrideRequest,
) (AttachmentHandle, error) {
	if err := handle.Validate(); err != nil {
		return AttachmentHandle{}, err
	}
	snapshot, err := r.snapshots.LoadSnapshot(ctx, handle)
	if err != nil {
		return AttachmentHandle{}, err
	}

	mode := request.Mode
	if mode == "" {
		mode = handle.Mode
	}
	policy := request.Policy
	if policy == "" {
		policy = AttachmentUseCapturedRepresentation
	}

	if policy == AttachmentUseCapturedRepresentation {
		for _, representation := range snapshot.Representations {
			if representation.Mode != mode ||
				representation.State != AttachmentRepresentationCaptured {
				continue
			}
			output := handle
			output.Mode = mode
			output.Digest = representation.Digest
			return output, nil
		}
		return AttachmentHandle{}, ErrAttachmentRepresentationMissing
	}

	if policy == AttachmentRequireOriginalSource {
		state, stateErr := r.InspectOriginalSource(ctx, handle)
		if stateErr != nil {
			return AttachmentHandle{}, stateErr
		}
		if state != AttachmentSourceStateOriginal {
			return AttachmentHandle{}, ErrAttachmentOriginalUnavailable
		}
	}

	if policy != AttachmentRefreshOriginalSource &&
		policy != AttachmentRequireOriginalSource {
		return AttachmentHandle{}, errors.New("attachment override policy is invalid")
	}

	reference := snapshot.Reference
	reference.Mode = string(mode)
	reference.Handle = nil
	return r.Capture(ctx, owner, reference, CaptureOptions{
		CaptureAllAvailable: true,
	})
}

func (r *Runtime) InspectOriginalSource(
	ctx context.Context,
	handle AttachmentHandle,
) (AttachmentSourceState, error) {
	if err := handle.Validate(); err != nil {
		return "", err
	}
	snapshot, err := r.snapshots.LoadSnapshot(ctx, handle)
	if err != nil {
		return "", err
	}

	if snapshot.Reference.Kind == AttachmentReferenceDirectory {
		if snapshot.Reference.Directory == nil {
			return AttachmentSourceStateUnreadable, nil
		}
		info, statErr := localAttachmentPathInfo(
			ctx,
			snapshot.Reference.Directory.Path,
		)
		if statErr != nil || !info.Exists {
			return AttachmentSourceStateMissing, nil
		}
		return AttachmentSourceStateOriginal, nil
	}

	source, err := AttachmentFromReference(snapshot.Reference)
	if err != nil {
		return AttachmentSourceStateUnreadable, nil
	}
	if err := source.PopulateRef(ctx, false); err != nil {
		if errors.Is(err, ErrUnreadableFile) {
			return AttachmentSourceStateMissing, nil
		}
		return AttachmentSourceStateUnreadable, nil
	}
	if source.isModifiedSinceSnapshot() {
		return AttachmentSourceStateChanged, nil
	}
	return AttachmentSourceStateOriginal, nil
}

func (r *Runtime) materializeHandle(
	ctx context.Context,
	handle AttachmentHandle,
	options MaterializeOptions,
) ([]ContentBlock, error) {
	if err := handle.Validate(); err != nil {
		return nil, err
	}
	snapshot, err := r.snapshots.LoadSnapshot(ctx, handle)
	if err != nil {
		return nil, err
	}

	if options.ValidateOriginalSource {
		state, stateErr := r.InspectOriginalSource(ctx, handle)
		if stateErr != nil {
			return nil, stateErr
		}
		if state != AttachmentSourceStateOriginal {
			text := "[Attachment: " + firstAttachmentText(
				handle.Label,
				string(handle.AttachmentID),
			) + " — attachment source changed after capture]"
			return []ContentBlock{{
				Kind: ContentBlockText,
				Text: &text,
			}}, nil
		}
	}

	if snapshot.Directory != nil {
		output := make([]ContentBlock, 0, len(snapshot.Directory.Children)+1)
		for _, child := range snapshot.Directory.Children {
			values, childErr := r.materializeHandle(
				ctx,
				child,
				MaterializeOptions{},
			)
			if childErr != nil {
				return nil, childErr
			}
			output = append(output, values...)
		}
		if snapshot.Directory.HasMore {
			text := fmt.Sprintf(
				"[Directory attachment %q was truncated after %d files.]",
				firstAttachmentText(handle.Label, snapshot.Directory.Root.Label),
				snapshot.Directory.ScannedFileCount,
			)
			output = append(output, ContentBlock{
				Kind: ContentBlockText,
				Text: &text,
			})
		}
		return output, nil
	}

	mode := options.Mode
	if mode == "" {
		mode = handle.Mode
	}
	for _, representation := range snapshot.Representations {
		if representation.Mode != mode {
			continue
		}
		if representation.State != AttachmentRepresentationCaptured {
			return nil, fmt.Errorf(
				"%w: %s",
				ErrAttachmentRepresentationMissing,
				representation.Failure,
			)
		}
		return []ContentBlock{
			cloneCapturedContentBlock(representation.Block),
		}, nil
	}
	return nil, ErrAttachmentRepresentationMissing
}

func (r *Runtime) captureRegular(
	ctx context.Context,
	owner AttachmentStorageOwner,
	inspection AttachmentInspection,
	options CaptureOptions,
) (AttachmentHandle, error) {
	source, err := AttachmentFromReference(inspection.Reference)
	if err != nil {
		return AttachmentHandle{}, err
	}

	modes := captureModes(
		inspection.DefaultMode,
		inspection.AvailableModes,
		options,
	)
	if len(modes) == 0 {
		return AttachmentHandle{}, errors.New("attachment has no capture mode")
	}

	snapshot := AttachmentSnapshot{
		ID:        AttachmentSnapshotID(r.newID()),
		CreatedAt: r.now(),
		Reference: inspection.Reference,
		Representations: make(
			[]AttachmentRepresentation,
			0,
			len(modes),
		),
	}

	selectedCaptured := false
	var selectedFailure error
	for _, mode := range modes {
		if err := ctx.Err(); err != nil {
			return AttachmentHandle{}, err
		}

		current := *source
		current.Mode = mode
		block, blockErr := current.BuildContentBlock(
			ctx,
			WithOverrideOriginalContentBlock(true),
			WithForceFetchContentBlock(true),
		)
		if blockErr != nil || block == nil {
			if blockErr == nil {
				blockErr = errors.New("attachment materialization returned no content")
			}
			snapshot.Representations = append(
				snapshot.Representations,
				AttachmentRepresentation{
					Mode:    mode,
					State:   AttachmentRepresentationUnavailable,
					Failure: blockErr.Error(),
				},
			)
			if mode == inspection.DefaultMode {
				selectedFailure = blockErr
			}
			continue
		}

		captured := cloneCapturedContentBlock(*block)
		snapshot.Representations = append(
			snapshot.Representations,
			AttachmentRepresentation{
				Mode:   mode,
				Block:  captured,
				Digest: contentBlockDigest(captured),
				State:  AttachmentRepresentationCaptured,
			},
		)
		if mode == inspection.DefaultMode {
			selectedCaptured = true
		}
	}

	if !selectedCaptured {
		if selectedFailure == nil {
			selectedFailure = ErrAttachmentRepresentationMissing
		}
		return AttachmentHandle{}, fmt.Errorf(
			"capture selected attachment representation: %w",
			selectedFailure,
		)
	}

	handle, err := r.snapshots.StoreSnapshot(ctx, owner, snapshot)
	if err != nil {
		return AttachmentHandle{}, err
	}
	return decorateAttachmentHandle(
		handle,
		snapshot,
		inspection.DefaultMode,
	), nil
}

func (r *Runtime) captureDirectory(
	ctx context.Context,
	owner AttachmentStorageOwner,
	inspection AttachmentInspection,
	options CaptureOptions,
) (AttachmentHandle, error) {
	if inspection.Reference.Directory == nil {
		return AttachmentHandle{}, errors.New("directory attachment has no directory facts")
	}

	children := make([]AttachmentHandle, 0, len(inspection.Reference.Directory.Expanded))
	for _, child := range inspection.Reference.Directory.Expanded {
		handle, err := r.Capture(ctx, owner, child, options)
		if err != nil {
			return AttachmentHandle{}, fmt.Errorf(
				"capture directory attachment child: %w",
				err,
			)
		}
		children = append(children, handle)
	}

	if len(children) == 0 {
		return AttachmentHandle{}, errors.New("directory attachment has no captured children")
	}

	snapshot := AttachmentSnapshot{
		ID:        AttachmentSnapshotID(r.newID()),
		CreatedAt: r.now(),
		Reference: inspection.Reference,
		Directory: &DirectoryAttachmentSnapshot{
			Root:             inspection.Reference,
			Children:         children,
			ScannedFileCount: inspection.Reference.Directory.ScannedFileCount,
			TotalSize:        inspection.Reference.Directory.TotalSize,
			HasMore:          inspection.Reference.Directory.HasMore,
			OverflowDirs: append(
				[]DirectoryOverflowInfo(nil),
				inspection.Reference.Directory.OverflowDirs...,
			),
		},
	}
	handle, err := r.snapshots.StoreSnapshot(ctx, owner, snapshot)
	if err != nil {
		return AttachmentHandle{}, err
	}
	handle.Label = inspection.Reference.Label
	handle.Mode = AttachmentContentBlockModeText
	handle.Kind = AttachmentDirectory
	handle.Digest = contentDigest(strings.Join(
		attachmentHandleIDs(children),
		"\x00",
	))
	return handle, nil
}

func inspectAttachmentReference(
	ctx context.Context,
	reference AttachmentReference,
) (AttachmentReference, *Attachment, error) {
	switch reference.Kind {
	case AttachmentReferenceFile, AttachmentReferenceImage:
		var local *LocalAttachmentReference
		if reference.Kind == AttachmentReferenceFile {
			local = reference.File
		} else {
			local = reference.Image
		}
		if local == nil {
			return AttachmentReference{}, nil, errors.New("local attachment reference is missing")
		}
		info, err := localAttachmentPathInfo(ctx, local.Path)
		if err != nil {
			return AttachmentReference{}, nil, err
		}
		if info.IsDir {
			return AttachmentReference{}, nil, errors.New("local attachment source is a directory")
		}
		value, err := BuildAttachmentForFile(ctx, &info)
		if err != nil {
			return AttachmentReference{}, nil, err
		}
		if reference.Kind == AttachmentReferenceImage &&
			value.Kind != AttachmentImage {
			return AttachmentReference{}, nil, errors.New("image attachment source is not an image")
		}
		normalized, err := ReferenceFromAttachment(value)
		if err != nil {
			return AttachmentReference{}, nil, err
		}
		if err := applyReferencePresentation(&normalized, reference); err != nil {
			return AttachmentReference{}, nil, err
		}
		return normalized, value, nil

	case AttachmentReferenceURL:
		if reference.URL == nil {
			return AttachmentReference{}, nil, errors.New("url attachment reference is missing")
		}
		value, err := BuildAttachmentForURLWithContext(ctx, reference.URL.URL)
		if err != nil {
			return AttachmentReference{}, nil, err
		}
		normalized, err := ReferenceFromAttachment(value)
		if err != nil {
			return AttachmentReference{}, nil, err
		}
		if err := applyReferencePresentation(&normalized, reference); err != nil {
			return AttachmentReference{}, nil, err
		}
		return normalized, value, nil

	case AttachmentReferenceGeneric:
		if reference.Generic == nil {
			return AttachmentReference{}, nil, errors.New("generic attachment reference is missing")
		}
		normalized := reference
		normalized.Generic = &GenericAttachmentReference{
			Handle:         strings.TrimSpace(reference.Generic.Handle),
			OriginalHandle: strings.TrimSpace(reference.Generic.OriginalHandle),
		}
		if normalized.Generic.Handle == "" {
			return AttachmentReference{}, nil, errors.New("generic attachment reference handle is required")
		}
		if normalized.Generic.OriginalHandle == "" {
			normalized.Generic.OriginalHandle = normalized.Generic.Handle
		}
		if normalized.Mode == "" {
			normalized.Mode = string(AttachmentContentBlockModeTextLink)
		}
		if len(normalized.AvailableModes) == 0 {
			normalized.AvailableModes = []string{
				string(AttachmentContentBlockModeTextLink),
			}
		}
		return normalized, &Attachment{
			Kind:  AttachmentDocIndex,
			Label: normalized.Label,
			Mode:  AttachmentContentBlockMode(normalized.Mode),
			GenericRef: &GenericRef{
				Handle:     normalized.Generic.Handle,
				OrigHandle: normalized.Generic.OriginalHandle,
			},
		}, nil

	case AttachmentReferenceDirectory:
		if reference.Directory == nil {
			return AttachmentReference{}, nil, errors.New("directory attachment reference is missing")
		}

		normalized := reference
		directory := *reference.Directory
		if len(directory.Expanded) == 0 {
			walk, err := WalkDirectoryWithFiles(
				ctx,
				directory.Path,
				DefaultDirectoryWalkMaxFiles,
			)
			if err != nil {
				return AttachmentReference{}, nil, err
			}
			directory.Path = walk.DirPath
			directory.OriginalPath = walk.DirPath
			directory.Name = firstAttachmentText(
				directory.Name,
				filepath.Base(walk.DirPath),
			)
			directory.ScannedFileCount = len(walk.Files)
			directory.TotalSize = walk.TotalSize
			directory.HasMore = walk.HasMore
			directory.OverflowDirs = append(
				[]DirectoryOverflowInfo(nil),
				walk.OverflowDirs...,
			)
			directory.Expanded = make(
				[]AttachmentReference,
				0,
				len(walk.Files),
			)
			for _, file := range walk.Files {
				child, childErr := BuildAttachmentForFile(ctx, &file)
				if childErr != nil {
					return AttachmentReference{}, nil, childErr
				}
				childReference, referenceErr := ReferenceFromAttachment(child)
				if referenceErr != nil {
					return AttachmentReference{}, nil, referenceErr
				}
				relative, relativeErr := filepath.Rel(walk.DirPath, file.Path)
				if relativeErr == nil && !strings.HasPrefix(relative, "..") {
					childReference.Label = filepath.ToSlash(relative)
				}
				directory.Expanded = append(directory.Expanded, childReference)
			}
		}
		normalized.Directory = &directory
		if normalized.Label == "" {
			normalized.Label = directory.Name
		}
		if normalized.Mode == "" {
			normalized.Mode = string(AttachmentContentBlockModeText)
		}
		if len(normalized.AvailableModes) == 0 {
			normalized.AvailableModes = []string{
				string(AttachmentContentBlockModeText),
			}
		}
		return normalized, nil, nil

	default:
		return AttachmentReference{}, nil, fmt.Errorf(
			"unsupported attachment reference kind %q",
			reference.Kind,
		)
	}
}

func localAttachmentPathInfo(
	ctx context.Context,
	path string,
) (PathInfo, error) {
	stat, err := llmtoolsutil.StatPath(ctx, fstool.StatPathArgs{
		Path: strings.TrimSpace(path),
	})
	if err != nil {
		return PathInfo{}, err
	}
	if stat == nil || !stat.Exists || stat.ModTime == nil {
		return PathInfo{}, errors.New("local attachment source is unavailable")
	}
	modifiedAt := stat.ModTime.UTC()
	return PathInfo{
		Path:    stat.Path,
		Name:    stat.Name,
		Exists:  stat.Exists,
		IsDir:   stat.IsDir,
		Size:    stat.SizeBytes,
		ModTime: &modifiedAt,
	}, nil
}

func applyReferencePresentation(
	output *AttachmentReference,
	input AttachmentReference,
) error {
	if output == nil {
		return errors.New("attachment reference output is unavailable")
	}
	if strings.TrimSpace(input.Label) != "" {
		output.Label = strings.TrimSpace(input.Label)
	}
	if strings.TrimSpace(input.Mode) == "" {
		return nil
	}
	for _, value := range output.AvailableModes {
		if value != input.Mode {
			continue
		}
		output.Mode = input.Mode
		return nil
	}
	return errors.New("attachment reference mode is unavailable")
}

func captureModes(
	defaultMode AttachmentContentBlockMode,
	available []AttachmentContentBlockMode,
	options CaptureOptions,
) []AttachmentContentBlockMode {
	values := append([]AttachmentContentBlockMode(nil), options.Modes...)
	if len(values) == 0 {
		if options.CaptureAllAvailable || len(available) != 0 {
			values = append(values, available...)
		} else if defaultMode != "" {
			values = []AttachmentContentBlockMode{defaultMode}
		}
	}
	if defaultMode != "" && !containsAttachmentMode(values, defaultMode) {
		values = append([]AttachmentContentBlockMode{defaultMode}, values...)
	}

	seen := make(map[AttachmentContentBlockMode]struct{}, len(values))
	output := make([]AttachmentContentBlockMode, 0, len(values))
	for _, value := range values {
		if value == "" {
			continue
		}
		if _, duplicate := seen[value]; duplicate {
			continue
		}
		seen[value] = struct{}{}
		output = append(output, value)
	}
	return output
}

func containsAttachmentMode(
	values []AttachmentContentBlockMode,
	want AttachmentContentBlockMode,
) bool {
	return slices.Contains(values, want)
}

func decorateAttachmentHandle(
	handle AttachmentHandle,
	snapshot AttachmentSnapshot,
	mode AttachmentContentBlockMode,
) AttachmentHandle {
	handle.Mode = mode
	handle.Label = snapshot.Reference.Label
	handle.Kind = attachmentKindForReference(snapshot.Reference)
	for _, representation := range snapshot.Representations {
		if representation.Mode == mode {
			handle.Digest = representation.Digest
			break
		}
	}
	return handle
}

func attachmentKindForReference(
	reference AttachmentReference,
) AttachmentKind {
	switch reference.Kind {
	case AttachmentReferenceFile:
		return AttachmentFile
	case AttachmentReferenceImage:
		return AttachmentImage
	case AttachmentReferenceURL:
		return AttachmentURL
	case AttachmentReferenceDirectory:
		return AttachmentDirectory
	default:
		return AttachmentDocIndex
	}
}

func attachmentHandleIDs(values []AttachmentHandle) []string {
	output := make([]string, 0, len(values))
	for _, value := range values {
		output = append(
			output,
			string(value.AttachmentID)+":"+string(value.SnapshotID),
		)
	}
	return output
}

func attachmentModes(values []string) []AttachmentContentBlockMode {
	output := make([]AttachmentContentBlockMode, 0, len(values))
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			output = append(
				output,
				AttachmentContentBlockMode(value),
			)
		}
	}
	return output
}

func contentBlockDigest(value ContentBlock) string {
	raw, _ := json.Marshal(value)
	return contentDigest(string(raw))
}

func contentDigest(value string) string {
	sum := sha256.Sum256([]byte(value))
	return "sha256:" + hex.EncodeToString(sum[:])
}

func cloneCapturedContentBlock(value ContentBlock) ContentBlock {
	output := value
	output.Text = cloneAttachmentString(value.Text)
	output.MIMEType = cloneAttachmentString(value.MIMEType)
	output.FileName = cloneAttachmentString(value.FileName)
	output.FilePath = cloneAttachmentString(value.FilePath)
	output.Base64Data = cloneAttachmentString(value.Base64Data)
	output.URL = cloneAttachmentString(value.URL)
	return output
}

func cloneAttachmentString(value *string) *string {
	if value == nil {
		return nil
	}
	output := *value
	return &output
}

func firstAttachmentText(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

// ReferenceFromAttachment converts existing attachment-domain source facts to
// the canonical durable reference. It performs no I/O.
func ReferenceFromAttachment(
	value *Attachment,
) (AttachmentReference, error) {
	if value == nil {
		return AttachmentReference{}, errors.New("attachment is nil")
	}

	output := AttachmentReference{
		Label:          value.Label,
		Mode:           string(value.Mode),
		AvailableModes: attachmentModeStrings(value.AvailableContentBlockModes),
	}

	switch value.Kind {
	case AttachmentFile:
		if value.FileRef == nil {
			return AttachmentReference{}, errors.New("file attachment has no reference")
		}
		ref := value.FileRef
		output.Kind = AttachmentReferenceFile
		output.File = &LocalAttachmentReference{
			Path:         ref.Path,
			OriginalPath: ref.OrigPath,
			Name:         ref.Name,
			Exists:       ref.Exists,
			IsDirectory:  ref.IsDir,
			Size:         ref.Size,
			OriginalSize: ref.OrigSize,
			ModifiedAt:   referenceTime(ref.ModTime),
			OriginalMod:  referenceTimeValue(ref.OrigModTime),
		}
		return output, nil

	case AttachmentImage:
		if value.ImageRef == nil {
			return AttachmentReference{}, errors.New("image attachment has no reference")
		}
		ref := value.ImageRef
		output.Kind = AttachmentReferenceImage
		output.Image = &LocalAttachmentReference{
			Path:         ref.Path,
			OriginalPath: ref.OrigPath,
			Name:         ref.Name,
			Exists:       ref.Exists,
			IsDirectory:  ref.IsDir,
			Size:         ref.Size,
			OriginalSize: ref.OrigSize,
			ModifiedAt:   referenceTime(ref.ModTime),
			OriginalMod:  referenceTimeValue(ref.OrigModTime),
			MIMEType:     string(ref.MIMEType),
			Width:        ref.Width,
			Height:       ref.Height,
			Format:       ref.Format,
		}
		return output, nil

	case AttachmentURL:
		if value.URLRef == nil {
			return AttachmentReference{}, errors.New("url attachment has no reference")
		}
		output.Kind = AttachmentReferenceURL
		output.URL = &URLAttachmentReference{
			URL:        value.URLRef.URL,
			Normalized: value.URLRef.Normalized,
			Original:   value.URLRef.OrigNormalized,
		}
		return output, nil

	case AttachmentDocIndex, AttachmentPR, AttachmentCommit:
		if value.GenericRef == nil {
			return AttachmentReference{}, errors.New("generic attachment has no reference")
		}
		output.Kind = AttachmentReferenceGeneric
		output.Generic = &GenericAttachmentReference{
			Handle:         value.GenericRef.Handle,
			OriginalHandle: value.GenericRef.OrigHandle,
		}
		return output, nil

	default:
		return AttachmentReference{}, fmt.Errorf(
			"attachment kind %q cannot produce a source reference",
			value.Kind,
		)
	}
}

// AttachmentFromReference creates an attachment-domain source object from a
// durable reference. It performs no source reads.
func AttachmentFromReference(
	reference AttachmentReference,
) (*Attachment, error) {
	switch reference.Kind {
	case AttachmentReferenceFile:
		if reference.File == nil {
			return nil, errors.New("file attachment reference is missing")
		}
		modifiedAt, err := parseAttachmentReferenceTime(reference.File.ModifiedAt)
		if err != nil {
			return nil, err
		}
		originalModifiedAt, err := parseAttachmentReferenceTime(reference.File.OriginalMod)
		if err != nil {
			return nil, err
		}
		original := time.Time{}
		if originalModifiedAt != nil {
			original = *originalModifiedAt
		}
		return &Attachment{
			Kind:                       AttachmentFile,
			Label:                      reference.Label,
			Mode:                       referenceMode(reference.Mode, AttachmentContentBlockModeText),
			AvailableContentBlockModes: attachmentModes(reference.AvailableModes),
			FileRef: &FileRef{
				Path:        reference.File.Path,
				Name:        reference.File.Name,
				Exists:      reference.File.Exists,
				IsDir:       reference.File.IsDirectory,
				Size:        reference.File.Size,
				ModTime:     modifiedAt,
				OrigPath:    reference.File.OriginalPath,
				OrigSize:    reference.File.OriginalSize,
				OrigModTime: original,
			},
		}, nil

	case AttachmentReferenceImage:
		if reference.Image == nil {
			return nil, errors.New("image attachment reference is missing")
		}
		modifiedAt, err := parseAttachmentReferenceTime(reference.Image.ModifiedAt)
		if err != nil {
			return nil, err
		}
		originalModifiedAt, err := parseAttachmentReferenceTime(reference.Image.OriginalMod)
		if err != nil {
			return nil, err
		}
		original := time.Time{}
		if originalModifiedAt != nil {
			original = *originalModifiedAt
		}
		return &Attachment{
			Kind:                       AttachmentImage,
			Label:                      reference.Label,
			Mode:                       referenceMode(reference.Mode, AttachmentContentBlockModeImage),
			AvailableContentBlockModes: attachmentModes(reference.AvailableModes),
			ImageRef: &ImageRef{
				Path:        reference.Image.Path,
				Name:        reference.Image.Name,
				Exists:      reference.Image.Exists,
				IsDir:       reference.Image.IsDirectory,
				Size:        reference.Image.Size,
				ModTime:     modifiedAt,
				Width:       reference.Image.Width,
				Height:      reference.Image.Height,
				Format:      reference.Image.Format,
				MIMEType:    MIMEType(reference.Image.MIMEType),
				OrigPath:    reference.Image.OriginalPath,
				OrigSize:    reference.Image.OriginalSize,
				OrigModTime: original,
			},
		}, nil

	case AttachmentReferenceURL:
		if reference.URL == nil {
			return nil, errors.New("url attachment reference is missing")
		}
		return &Attachment{
			Kind:                       AttachmentURL,
			Label:                      reference.Label,
			Mode:                       referenceMode(reference.Mode, AttachmentContentBlockModePageContent),
			AvailableContentBlockModes: attachmentModes(reference.AvailableModes),
			URLRef: &URLRef{
				URL:            reference.URL.URL,
				Normalized:     reference.URL.Normalized,
				OrigNormalized: reference.URL.Original,
			},
		}, nil

	case AttachmentReferenceGeneric:
		if reference.Generic == nil {
			return nil, errors.New("generic attachment reference is missing")
		}
		return &Attachment{
			Kind:  AttachmentDocIndex,
			Label: reference.Label,
			Mode:  AttachmentContentBlockModeTextLink,
			GenericRef: &GenericRef{
				Handle:     reference.Generic.Handle,
				OrigHandle: reference.Generic.OriginalHandle,
			},
		}, nil

	default:
		return nil, fmt.Errorf(
			"attachment reference kind %q cannot materialize a regular attachment",
			reference.Kind,
		)
	}
}

func attachmentModeStrings(
	values []AttachmentContentBlockMode,
) []string {
	output := make([]string, 0, len(values))
	for _, value := range values {
		if value != "" {
			output = append(output, string(value))
		}
	}
	return output
}

func referenceMode(
	value string,
	fallback AttachmentContentBlockMode,
) AttachmentContentBlockMode {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return AttachmentContentBlockMode(value)
}

func parseAttachmentReferenceTime(value string) (*time.Time, error) {
	if strings.TrimSpace(value) == "" {
		return nil, nil
	}
	parsed, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return nil, err
	}
	parsed = parsed.UTC()
	return &parsed, nil
}

func referenceTime(value *time.Time) string {
	if value == nil {
		return ""
	}
	return value.UTC().Format(time.RFC3339Nano)
}

func referenceTimeValue(value time.Time) string {
	if value.IsZero() {
		return ""
	}
	return value.UTC().Format(time.RFC3339Nano)
}
