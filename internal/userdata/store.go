package userdata

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/storeid"
	"github.com/flexigpt/mapstore-go"
	"github.com/flexigpt/mapstore-go/jsonencdec"
)

type Store struct {
	baseDir  string
	registry AppRegistry

	files *mapstore.MapDirectoryStore
	users *mapstore.MapFileStore
}

// NewStore opens the application user data directory.
//
// The caller supplies the userdata directory itself, not the
// application data directory that contains it.
func NewStore(
	baseDir string,
	registry AppRegistry,
) (*Store, error) {
	if strings.TrimSpace(baseDir) == "" || registry == nil {
		return nil, ErrInvalidArgument
	}

	root, err := filepath.Abs(baseDir)
	if err != nil {
		return nil, fmt.Errorf(
			"resolve userdata directory: %w",
			err,
		)
	}

	if err := os.MkdirAll(root, 0o700); err != nil {
		return nil, fmt.Errorf(
			"create userdata directory: %w",
			err,
		)
	}

	files, err := mapstore.NewMapDirectoryStore(
		root,
		false,
		&partitionProvider{},
		jsonencdec.JSONEncoderDecoder{},
		mapstore.WithDirLogger(slog.Default()),
	)
	if err != nil {
		return nil, fmt.Errorf(
			"initialize userdata directory store: %w",
			err,
		)
	}

	users, err := files.OpenFile(
		fileKey(".", usersFile),
		true,
		map[string]any{
			DefaultUserID: DefaultUserName,
		},
	)
	if err != nil {
		_ = files.CloseAll()

		return nil, fmt.Errorf(
			"initialize user registry: %w",
			err,
		)
	}

	store := &Store{
		baseDir:  root,
		registry: registry,
		files:    files,
		users:    users,
	}

	if err := store.ensureDefaultUser(); err != nil {
		_ = store.Close()

		return nil, fmt.Errorf(
			"initialize default user: %w",
			err,
		)
	}

	slog.Info("userdata store ready", "directory", root)

	return store, nil
}

func (s *Store) Close() error {
	if s == nil || s.files == nil {
		return nil
	}

	// Users is also owned by the directory store.
	return s.files.CloseAll()
}

// appDirectory checks the live application registry before
// returning the application's relative storage directory.
func (s *Store) appDirectory(
	ctx context.Context,
	appID string,
) (string, error) {
	if !storeid.Valid(appID) {
		return "", fmt.Errorf(
			"%w: invalid appId %q",
			ErrInvalidArgument,
			appID,
		)
	}

	registered, err := s.registry.IsAppRegistered(ctx, appID)
	if err != nil {
		return "", fmt.Errorf(
			"check registration for application %q: %w",
			appID,
			err,
		)
	}

	if !registered {
		return "", fmt.Errorf(
			"%w: %s",
			ErrAppNotRegistered,
			appID,
		)
	}

	return filepath.Join(
		appsDirectory,
		appPrefix+appID,
	), nil
}
