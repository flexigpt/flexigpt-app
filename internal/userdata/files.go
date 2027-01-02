package userdata

import (
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"unicode/utf8"

	"github.com/flexigpt/mapstore-go"
	"github.com/flexigpt/mapstore-go/dirpartition"
	"github.com/flexigpt/mapstore-go/jsonencdec"
)

// partitionProvider uses internally constructed relative directories.
//
// The root is the unscoped partition. All application and user
// partitions are explicitly addressed by this package.
type partitionProvider struct {
	dirpartition.NoPartitionProvider
}

func (p *partitionProvider) GetPartitionDir(
	key mapstore.FileKey,
) (string, error) {
	dir, ok := key.XAttr.(string)
	if !ok || dir == "" || !filepath.IsLocal(dir) {
		return "", fmt.Errorf(
			"%w: invalid storage partition",
			ErrInvalidArgument,
		)
	}

	return filepath.Clean(dir), nil
}

func fileKey(
	dir string,
	name string,
) mapstore.FileKey {
	return mapstore.FileKey{
		FileName: name,
		XAttr:    dir,
	}
}

func schemaFilename(name string) string {
	return schemaPrefix + name + jsonExtension
}

func normalizeDocumentID(id string) (string, error) {
	if id == "" {
		return DefaultDocumentID, nil
	}

	if !utf8.ValidString(id) ||
		len(id) > MaxDocumentIDBytes ||
		strings.TrimSpace(id) == "" {
		return "", fmt.Errorf(
			"%w: invalid documentId",
			ErrInvalidArgument,
		)
	}

	return id, nil
}

func documentFilename(id string) string {
	return documentPrefix +
		hex.EncodeToString([]byte(id)) +
		jsonExtension
}

func documentIDFromFilename(name string) (string, error) {
	if !strings.HasPrefix(name, documentPrefix) ||
		!strings.HasSuffix(name, jsonExtension) {
		return "", fmt.Errorf(
			"%w: invalid document filename %q",
			ErrInvalidStoredData,
			name,
		)
	}

	encoded := strings.TrimSuffix(
		strings.TrimPrefix(name, documentPrefix),
		jsonExtension,
	)

	value, err := hex.DecodeString(encoded)
	if err != nil {
		return "", fmt.Errorf(
			"%w: invalid document filename %q",
			ErrInvalidStoredData,
			name,
		)
	}

	id, err := normalizeDocumentID(string(value))
	if err != nil || documentFilename(id) != name {
		return "", fmt.Errorf(
			"%w: noncanonical document filename %q",
			ErrInvalidStoredData,
			name,
		)
	}

	return id, nil
}

// normalizeObject converts typed Go values to the JSON-native
// representation expected by MapStore.
//
// This also rejects unsupported JSON values before attempting
// to persist a document.
func normalizeObject(
	value map[string]any,
) (map[string]any, error) {
	if value == nil {
		return nil, fmt.Errorf(
			"%w: document body is required",
			ErrInvalidArgument,
		)
	}

	raw, err := jsonencdec.StructWithJSONTagsToMap(value)
	if err != nil {
		return nil, fmt.Errorf(
			"%w: invalid JSON document: %w",
			ErrInvalidArgument,
			err,
		)
	}

	return raw, nil
}

// readFile returns nil without an error when the file is absent.
//
// MapStore's createIfNotExists=false error does not wrap
// fs.ErrNotExist in every missing-file path. The filesystem check
// distinguishes absence from malformed or unreadable files.
func (s *Store) readFile(
	dir string,
	name string,
) (map[string]any, error) {
	path := filepath.Join(s.baseDir, dir, name)

	info, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("inspect userdata file: %w", err)
	}

	if !info.Mode().IsRegular() || info.Size() == 0 {
		return nil, fmt.Errorf(
			"%w: invalid file %q",
			ErrInvalidStoredData,
			name,
		)
	}

	value, err := s.files.GetFileData(
		fileKey(dir, name),
		true,
	)
	if err != nil {
		if _, statErr := os.Lstat(path); errors.Is(statErr, fs.ErrNotExist) {
			return nil, nil
		}

		return nil, fmt.Errorf(
			"read userdata file %q: %w",
			name,
			err,
		)
	}

	if value == nil {
		return nil, fmt.Errorf(
			"%w: expected a JSON object in %q",
			ErrInvalidStoredData,
			name,
		)
	}

	return value, nil
}

// listFiles discovers managed files in one known partition.
//
// Os.ReadDir returns entries in filename order. Reading the directory
// directly also distinguishes an absent directory from a permission
// failure. MapStore remains responsible for reading file contents.
func (s *Store) listFiles(
	dir string,
	prefix string,
) ([]string, error) {
	entries, err := os.ReadDir(
		filepath.Join(s.baseDir, dir),
	)
	if errors.Is(err, fs.ErrNotExist) {
		return []string{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf(
			"list userdata partition %q: %w",
			dir,
			err,
		)
	}

	names := make([]string, 0, len(entries))

	for _, entry := range entries {
		name := entry.Name()

		if !strings.HasPrefix(name, prefix) ||
			!strings.HasSuffix(name, jsonExtension) {
			continue
		}

		if !entry.Type().IsRegular() {
			return nil, fmt.Errorf(
				"%w: unexpected entry %q",
				ErrInvalidStoredData,
				name,
			)
		}

		names = append(names, name)
	}

	return names, nil
}

// ensureFile creates a file with initialData if absent.
//
// An existing file is never replaced by this operation.
// Repeating an identical request is idempotent.
func (s *Store) ensureFile(
	dir string,
	name string,
	initialData map[string]any,
	conflict error,
) error {
	file, err := s.files.OpenFile(
		fileKey(dir, name),
		true,
		initialData,
	)
	if err != nil {
		return fmt.Errorf(
			"open userdata file %q: %w",
			name,
			err,
		)
	}

	current, err := file.GetAll(true)
	if err != nil {
		return fmt.Errorf(
			"read existing userdata file %q: %w",
			name,
			err,
		)
	}

	if !reflect.DeepEqual(current, initialData) {
		return fmt.Errorf("%w: %s", conflict, name)
	}

	return nil
}
