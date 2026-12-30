// Package fsdir provides the native filesystem Source driver.
//
// It owns filesystem-root normalization, traversal exclusions, symlink-aware
// snapshot behavior, and optional trusted native-path resolution.
package fsdir

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/driver"
	sourceModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/cryptoutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	directoryReadBatchSize = 256
)

const Kind sourceModel.SourceKind = "fs-directory"

type Config struct {
	RootPath string `json:"rootPath"`
}

type Adapter struct {
	traversalPolicy normalizedTraversalPolicy
}

func New() *Adapter {
	adapter, err := NewWithTraversalPolicy(nil)
	if err != nil {
		panic(err)
	}
	return adapter
}

func NewWithTraversalPolicy(policy *TraversalPolicy) (*Adapter, error) {
	normalized, err := normalizeTraversalPolicy(policy)
	if err != nil {
		return nil, err
	}
	return &Adapter{traversalPolicy: normalized}, nil
}

func (a *Adapter) Kind() sourceModel.SourceKind {
	return Kind
}

func (a *Adapter) NormalizeConfig(
	ctx context.Context,
	raw json.RawMessage,
) (json.RawMessage, error) {
	canonical, err := jsonutil.CanonicalizeObject(raw, storeSpec.MaxConfigBytes)
	if err != nil {
		return nil, fmt.Errorf("%w: filesystem source config: %w", storeSpec.ErrInvalid, err)
	}

	var config Config
	if err := jsonutil.DecodeCanonicalObjectBytesInto(
		canonical,
		&config,
		storeSpec.MaxConfigBytes,
	); err != nil {
		return nil, fmt.Errorf("%w: decode filesystem source config: %w", storeSpec.ErrInvalid, err)
	}
	root, err := normalizeFilesystemRoot(config.RootPath)
	if err != nil {
		return nil, err
	}
	config.RootPath = root

	encoded, err := json.Marshal(config)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(encoded), nil
}

func (a *Adapter) Open(
	ctx context.Context,
	value sourceModel.Source,
) (driver.Snapshot, error) {
	config, err := decodeConfig(value.Config)
	if err != nil {
		return nil, err
	}
	generation, err := fingerprint(ctx, config.RootPath, a.traversalPolicy)
	if err != nil {
		return nil, err
	}
	return &snapshot{
		root:            config.RootPath,
		generation:      generation,
		traversalPolicy: a.traversalPolicy,
	}, nil
}

// OpenDiscovery opens a snapshot whose generation includes only configured
// declaration candidates. Unrelated source files therefore cannot make a
// declaration refresh fail because they are too large or cannot be read.
func (a *Adapter) OpenDiscovery(
	ctx context.Context,
	value sourceModel.Source,
) (driver.Snapshot, error) {
	if value.Discovery.Empty() {
		return a.Open(ctx, value)
	}

	config, err := decodeConfig(value.Config)
	if err != nil {
		return nil, err
	}
	discovery := value.Discovery.Effective()
	if err := discovery.Validate(); err != nil {
		return nil, err
	}
	generation, err := fingerprintDiscovery(
		ctx,
		config.RootPath,
		a.traversalPolicy,
		discovery,
	)
	if err != nil {
		return nil, err
	}
	return &snapshot{
		root:            config.RootPath,
		generation:      generation,
		traversalPolicy: a.traversalPolicy,
		discovery:       &discovery,
	}, nil
}

// ResolveLocalPath returns the existing native path for a locator inside this
// filesystem source. It is used only by trusted runtime integrations after a
// consumer has approved a selected record.
//
// The returned path is never part of a portable definition or public API
// projection.
func (a *Adapter) ResolveLocalPath(
	ctx context.Context,
	value sourceModel.Source,
	locator storeSpec.Locator,
) (string, error) {
	if a.traversalPolicy.excludesLocator(string(locator)) {
		return "", fmt.Errorf(
			"%w: source locator %q is excluded by traversal policy",
			storeSpec.ErrNotFound,
			locator,
		)
	}
	config, err := decodeConfig(value.Config)
	if err != nil {
		return "", err
	}
	return resolveNativePath(config.RootPath, locator)
}

func decodeConfig(raw json.RawMessage) (Config, error) {
	canonical, err := jsonutil.CanonicalizeObject(raw, storeSpec.MaxConfigBytes)
	if err != nil {
		return Config{}, err
	}
	var config Config
	if err := jsonutil.DecodeCanonicalObjectBytesInto(
		canonical,
		&config,
		storeSpec.MaxConfigBytes,
	); err != nil {
		return Config{}, err
	}
	if !filepath.IsAbs(config.RootPath) ||
		filepath.Clean(config.RootPath) != config.RootPath {
		return Config{}, fmt.Errorf(
			"%w: invalid normalized filesystem root",
			storeSpec.ErrInvalid,
		)
	}
	if err := validateFilesystemRoot(config.RootPath); err != nil {
		return Config{}, err
	}
	return config, nil
}

func normalizeFilesystemRoot(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "", fmt.Errorf(
			"%w: filesystem root path is required",
			storeSpec.ErrInvalid,
		)
	}
	if !filepath.IsAbs(raw) {
		return "", fmt.Errorf(
			"%w: filesystem root path must be absolute",
			storeSpec.ErrInvalid,
		)
	}

	root := filepath.Clean(raw)
	info, err := os.Stat(root)
	if err != nil {
		return "", fmt.Errorf("stat filesystem source root: %w", err)
	}
	if !info.IsDir() {
		return "", fmt.Errorf(
			"%w: filesystem source root is not a directory",
			storeSpec.ErrInvalid,
		)
	}
	return root, nil
}

func validateFilesystemRoot(root string) error {
	info, err := os.Stat(root)
	if err != nil {
		return fmt.Errorf(
			"%w: filesystem source root is unavailable: %w",
			storeSpec.ErrSourceUnavailable,
			err,
		)
	}
	if !info.IsDir() {
		return fmt.Errorf(
			"%w: filesystem source root is no longer a directory",
			storeSpec.ErrSourceUnavailable,
		)
	}
	return nil
}

func fingerprint(ctx context.Context, root string, policy normalizedTraversalPolicy) (string, error) {
	type entry struct {
		relative string
		size     int64
	}

	values := make([]entry, 0)
	visited := 0

	var walk func(location string, depth int) error
	walk = func(location string, depth int) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		info, err := os.Stat(location)
		if err != nil {
			return err
		}
		if location == root && !info.IsDir() {
			return fmt.Errorf(
				"%w: filesystem source root is no longer a directory",
				storeSpec.ErrSourceUnavailable,
			)
		}

		if location != root {
			visited++
			if visited > storeSpec.DefaultMaxEntries {
				return fmt.Errorf(
					"%w: source exceeds %d entries",
					storeSpec.ErrInvalid,
					storeSpec.DefaultMaxEntries,
				)
			}
			relative, err := filepath.Rel(root, location)
			if err != nil {
				return err
			}
			if depth > storeSpec.DefaultMaxDepth {
				return fmt.Errorf(
					"%w: source exceeds traversal depth %d",
					storeSpec.ErrInvalid,
					storeSpec.DefaultMaxDepth,
				)
			}
			if info.IsDir() &&
				(policy.shouldSkipDirectory(info.Name()) ||
					policy.isGitSubmoduleDirectory(location)) {
				return nil
			}
			// Only regular files affect declaration refresh. Directories,
			// symlinks, and other special files affect traversal but not
			// source bytes consumed by refresh.
			if !info.Mode().IsRegular() {
				return nil
			}
			values = append(values, entry{
				relative: filepath.ToSlash(relative),
				size:     info.Size(),
			})
		}

		if !info.IsDir() {
			return nil
		}

		directory, err := os.Open(location)
		if err != nil {
			return err
		}
		for {
			children, readErr := directory.ReadDir(directoryReadBatchSize)
			for _, child := range children {
				if err := walk(
					filepath.Join(location, child.Name()),
					depth+1,
				); err != nil {
					closeErr := directory.Close()
					return errors.Join(err, closeErr)
				}
			}
			if readErr == io.EOF {
				break
			}
			if readErr != nil {
				closeErr := directory.Close()
				return errors.Join(readErr, closeErr)
			}
		}
		return directory.Close()
	}

	if err := walk(root, 0); err != nil {
		return "", err
	}
	sort.Slice(values, func(left, right int) bool {
		return values[left].relative < values[right].relative
	})

	hash := cryptoutil.NewDigestWriter()
	var totalBytes int64

	for _, value := range values {
		_, _ = fmt.Fprintf(
			hash,
			"%s\x00%d\x00",
			value.relative,
			value.size,
		)
		if value.size < 0 ||
			value.size > storeSpec.MaxScanBytes-totalBytes {
			return "", fmt.Errorf(
				"%w: source exceeds byte limit",
				storeSpec.ErrInvalid,
			)
		}

		path := filepath.Join(root, filepath.FromSlash(value.relative))
		file, err := os.Open(path)
		if err != nil {
			return "", err
		}
		info, statErr := file.Stat()
		if statErr != nil {
			_ = file.Close()
			return "", statErr
		}
		if !info.Mode().IsRegular() || info.Size() != value.size {
			_ = file.Close()
			return "", fmt.Errorf(
				"%w: source entry %q changed during fingerprinting",
				storeSpec.ErrConflict,
				value.relative,
			)
		}

		_, _ = io.WriteString(hash, "content\x00")
		written, copyErr := io.Copy(
			hash,
			io.LimitReader(file, value.size+1),
		)
		closeErr := file.Close()
		if copyErr != nil {
			return "", copyErr
		}
		if closeErr != nil {
			return "", closeErr
		}
		if written != value.size {
			return "", fmt.Errorf(
				"%w: source entry %q changed during fingerprinting",
				storeSpec.ErrConflict,
				value.relative,
			)
		}
		_, _ = hash.Write([]byte{0})
		totalBytes += written
	}
	return string(hash.Digest()), nil
}

type discoveryFingerprintCandidate struct {
	locator storeSpec.Locator
	size    int64
}

func fingerprintDiscovery(
	ctx context.Context,
	root string,
	policy normalizedTraversalPolicy,
	discovery sourceModel.DiscoverySpec,
) (_ string, returnErr error) {
	defer func() {
		returnErr = classifyFilesystemAccessError(returnErr)
	}()

	specification := discovery.Effective()
	if err := specification.Validate(); err != nil {
		return "", err
	}

	rootInfo, err := os.Stat(root)
	if err != nil {
		return "", err
	}
	if !rootInfo.IsDir() {
		return "", fmt.Errorf(
			"%w: filesystem source root is no longer a directory",
			storeSpec.ErrSourceUnavailable,
		)
	}

	candidates := make(map[storeSpec.Locator]discoveryFingerprintCandidate)
	markers := make([]string, 0)
	addCandidate := func(locator storeSpec.Locator, size int64) error {
		if size < 0 {
			return fmt.Errorf(
				"%w: source entry %q has a negative size",
				storeSpec.ErrInvalid,
				locator,
			)
		}
		if current, found := candidates[locator]; found {
			if current.size != size {
				return fmt.Errorf(
					"%w: source entry %q changed during discovery fingerprinting",
					storeSpec.ErrConflict,
					locator,
				)
			}
			return nil
		}
		if len(candidates) >= specification.MaxCandidates {
			return fmt.Errorf(
				"%w: discovery exceeds %d candidates",
				storeSpec.ErrInvalid,
				specification.MaxCandidates,
			)
		}
		candidates[locator] = discoveryFingerprintCandidate{
			locator: locator,
			size:    size,
		}
		return nil
	}

	for _, locator := range specification.ExplicitLocators {
		location, err := resolveWithinRoot(root, locator)
		if err != nil {
			return "", err
		}
		info, err := os.Stat(location)
		switch {
		case errors.Is(err, os.ErrNotExist):
			markers = append(markers, "missing:"+string(locator))
			continue
		case err != nil:
			return "", err
		case !info.Mode().IsRegular():
			markers = append(
				markers,
				fmt.Sprintf(
					"nonregular:%s:%d:%d",
					locator,
					info.Mode(),
					info.Size(),
				),
			)
			continue
		}
		if err := addCandidate(locator, info.Size()); err != nil {
			return "", err
		}
	}

	visited := 0
	for _, scope := range specification.DirectoryRoots {
		if err := fingerprintDiscoveryDirectory(
			ctx,
			root,
			scope,
			policy,
			specification.MaxEntries,
			specification.MaxDepth,
			&visited,
			addCandidate,
		); err != nil {
			return "", err
		}
	}

	orderedMarkers := append([]string(nil), markers...)
	sort.Strings(orderedMarkers)
	orderedCandidates := make(
		[]discoveryFingerprintCandidate,
		0,
		len(candidates),
	)
	for _, candidate := range candidates {
		orderedCandidates = append(orderedCandidates, candidate)
	}
	sort.Slice(orderedCandidates, func(left, right int) bool {
		return orderedCandidates[left].locator < orderedCandidates[right].locator
	})

	hash := cryptoutil.NewDigestWriter()
	_, _ = io.WriteString(hash, "artifact-fs-discovery/v1\x00")
	for _, marker := range orderedMarkers {
		_, _ = fmt.Fprintf(hash, "marker\x00%s\x00", marker)
	}

	var totalBytes int64
	for _, candidate := range orderedCandidates {
		_, _ = fmt.Fprintf(
			hash,
			"file\x00%s\x00%d\x00",
			candidate.locator,
			candidate.size,
		)

		if candidate.size > specification.MaxCandidateBytes {
			_, _ = io.WriteString(hash, "oversized\x00")
			continue
		}
		if candidate.size > specification.MaxTotalBytes-totalBytes {
			return "", fmt.Errorf(
				"%w: discovery exceeds total byte limit",
				storeSpec.ErrInvalid,
			)
		}

		location := filepath.Join(
			root,
			filepath.FromSlash(string(candidate.locator)),
		)
		file, err := os.Open(location)
		if err != nil {
			return "", err
		}
		info, statErr := file.Stat()
		if statErr != nil {
			_ = file.Close()
			return "", statErr
		}
		if !info.Mode().IsRegular() || info.Size() != candidate.size {
			_ = file.Close()
			return "", fmt.Errorf(
				"%w: source entry %q changed during discovery fingerprinting",
				storeSpec.ErrConflict,
				candidate.locator,
			)
		}

		written, copyErr := io.Copy(
			hash,
			io.LimitReader(file, candidate.size+1),
		)
		closeErr := file.Close()
		if copyErr != nil {
			return "", copyErr
		}
		if closeErr != nil {
			return "", closeErr
		}
		if written != candidate.size {
			return "", fmt.Errorf(
				"%w: source entry %q changed during discovery fingerprinting",
				storeSpec.ErrConflict,
				candidate.locator,
			)
		}
		_, _ = hash.Write([]byte{0})
		totalBytes += written
	}

	return string(hash.Digest()), nil
}

func fingerprintDiscoveryDirectory(
	ctx context.Context,
	root string,
	scope sourceModel.DirectoryRoot,
	policy normalizedTraversalPolicy,
	maximumEntries int,
	maximumDepth int,
	visited *int,
	addCandidate func(storeSpec.Locator, int64) error,
) (returnErr error) {
	location, err := resolveWithinRoot(root, scope.Root)
	if err != nil {
		return err
	}
	info, err := os.Stat(location)
	switch {
	case errors.Is(err, os.ErrNotExist):
		return fmt.Errorf(
			"%w: discovery directory %q is unavailable",
			storeSpec.ErrSourceUnavailable,
			scope.Root,
		)
	case err != nil:
		return err
	case !info.IsDir():
		return fmt.Errorf(
			"%w: discovery root %q is not a directory",
			storeSpec.ErrInvalid,
			scope.Root,
		)
	}

	selection, err := storeSpec.NewPathSelection(
		scope.IncludePatterns,
		scope.ExcludePatterns,
	)
	if err != nil {
		return err
	}

	var walk func(string, storeSpec.Locator, int) error
	walk = func(
		directoryPath string,
		directoryLocator storeSpec.Locator,
		depth int,
	) (walkErr error) {
		directory, err := os.Open(directoryPath)
		if err != nil {
			return err
		}
		defer func() {
			walkErr = errors.Join(walkErr, directory.Close())
		}()

		for {
			children, readErr := directory.ReadDir(directoryReadBatchSize)
			for _, child := range children {
				if err := ctx.Err(); err != nil {
					return err
				}
				(*visited)++
				if *visited > maximumEntries {
					return fmt.Errorf(
						"%w: discovery exceeds %d entries",
						storeSpec.ErrInvalid,
						maximumEntries,
					)
				}

				childLocator, err := joinLocator(
					directoryLocator,
					child.Name(),
				)
				if err != nil {
					return err
				}
				nextDepth := depth + 1
				if nextDepth > maximumDepth {
					return fmt.Errorf(
						"%w: discovery exceeds depth %d at %q",
						storeSpec.ErrInvalid,
						maximumDepth,
						childLocator,
					)
				}

				childPath := filepath.Join(directoryPath, child.Name())
				childInfo, err := os.Stat(childPath)
				switch {
				case errors.Is(err, os.ErrNotExist):
					return fmt.Errorf(
						"%w: discovery directory changed while scanning %q",
						storeSpec.ErrSourceUnavailable,
						childLocator,
					)
				case err != nil:
					return err
				}

				if childInfo.IsDir() {
					if policy.shouldSkipDirectory(childInfo.Name()) ||
						policy.isGitSubmoduleDirectory(childPath) {
						continue
					}
					if scope.Recursive {
						if err := walk(
							childPath,
							childLocator,
							nextDepth,
						); err != nil {
							return err
						}
					}
					continue
				}
				if !childInfo.Mode().IsRegular() {
					continue
				}

				relative, found := discoveryFingerprintRelative(
					scope.Root,
					childLocator,
				)
				if !found {
					return fmt.Errorf(
						"%w: discovery entry %q escapes root %q",
						storeSpec.ErrInvalid,
						childLocator,
						scope.Root,
					)
				}
				matched, err := selection.Match(relative)
				if err != nil {
					return err
				}
				if !matched {
					continue
				}
				if err := addCandidate(
					childLocator,
					childInfo.Size(),
				); err != nil {
					return err
				}
			}
			if readErr == io.EOF {
				return nil
			}
			if readErr != nil {
				return readErr
			}
		}
	}

	return walk(location, scope.Root, 0)
}

func discoveryFingerprintRelative(
	root storeSpec.Locator,
	locator storeSpec.Locator,
) (string, bool) {
	if root == "." {
		return string(locator), true
	}
	relative, found := strings.CutPrefix(
		string(locator),
		string(root)+"/",
	)
	return relative, found && relative != ""
}

func classifyFilesystemAccessError(err error) error {
	if err == nil {
		return nil
	}
	switch {
	case errors.Is(err, context.Canceled),
		errors.Is(err, context.DeadlineExceeded),
		errors.Is(err, storeSpec.ErrSourceUnavailable),
		errors.Is(err, storeSpec.ErrConflict),
		errors.Is(err, storeSpec.ErrInvalid),
		errors.Is(err, storeSpec.ErrNotFound),
		errors.Is(err, storeSpec.ErrClosed):
		return err
	default:
		return fmt.Errorf(
			"%w: filesystem source access: %w",
			storeSpec.ErrSourceUnavailable,
			err,
		)
	}
}
