package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	sourceModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec/diagnostic"
)

const sourceColumns = `
	id, root_id, root_storage_key, storage_key,
	kind, display_name, enabled, config_json, discovery_json,
	health_status, health_source_revision, health_observed_at, health_diagnostics_json,
	revision, created_at, modified_at, retired_at`

func (s *Store) createSource(ctx context.Context, value sourceModel.Source) error {
	discoveryRaw, err := encodeJSON(value.Discovery.Normalized())
	if err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	rootValue, err := getActiveRootTx(ctx, tx, value.RootID)
	if err != nil {
		return err
	}
	if rootValue.StorageKey != value.RootStorageKey {
		return fmt.Errorf("%w: Source Root storage key does not match Root metadata", storeSpec.ErrInvalid)
	}
	_, err = tx.ExecContext(
		ctx,
		`INSERT INTO artifact_sources (id, root_id, root_storage_key, storage_key, kind, display_name, enabled, config_json, discovery_json, revision, created_at, modified_at, retired_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		string(value.ID),
		string(value.RootID),
		string(value.RootStorageKey),
		string(value.StorageKey),
		string(value.Kind),
		value.DisplayName,
		boolInt(value.Enabled),
		[]byte(value.Config),
		discoveryRaw,
		value.Revision,
		timeValue(value.CreatedAt),
		timeValue(value.ModifiedAt),
		nullableTime(value.RetiredAt),
	)
	if err != nil {
		return sqliteError(err)
	}
	return tx.Commit()
}

func (s *Store) getSource(
	ctx context.Context,
	rootID rootModel.RootID,
	id sourceModel.SourceID,
) (sourceModel.Source, error) {
	if err := s.requireActiveRoot(ctx, rootID); err != nil {
		return sourceModel.Source{}, err
	}
	value, err := scanSource(
		s.db.QueryRowContext(
			ctx,
			`SELECT `+sourceColumns+` FROM artifact_sources WHERE root_id = ? AND id = ? AND retired_at IS NULL`,
			string(rootID),
			string(id),
		),
	)
	if errors.Is(err, sql.ErrNoRows) {
		return sourceModel.Source{}, fmt.Errorf("%w: Source %q in Root %q", storeSpec.ErrSourceNotFound, id, rootID)
	}
	return value, err
}

func (s *Store) findSourceByStorageKey(
	ctx context.Context,
	rootID rootModel.RootID,
	storageKey storeSpec.StorageKey,
) (sourceModel.Source, error) {
	if err := s.requireActiveRoot(ctx, rootID); err != nil {
		return sourceModel.Source{}, err
	}
	value, err := scanSource(
		s.db.QueryRowContext(
			ctx,
			`SELECT `+sourceColumns+` FROM artifact_sources WHERE root_id = ? AND storage_key = ?`,
			string(rootID),
			string(storageKey),
		),
	)
	if errors.Is(err, sql.ErrNoRows) {
		return sourceModel.Source{}, fmt.Errorf(
			"%w: Source storage key %q in Root %q",
			storeSpec.ErrSourceNotFound,
			storageKey,
			rootID,
		)
	}
	return value, err
}

func (s *Store) listSources(ctx context.Context, rootID rootModel.RootID) ([]sourceModel.Source, error) {
	if err := s.requireActiveRoot(ctx, rootID); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(
		ctx,
		`SELECT `+sourceColumns+` FROM artifact_sources WHERE root_id = ? AND retired_at IS NULL ORDER BY modified_at DESC, id ASC`,
		string(rootID),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	output := make([]sourceModel.Source, 0)
	for rows.Next() {
		value, err := scanSource(rows)
		if err != nil {
			return nil, err
		}
		output = append(output, value.Clone())
	}
	return output, rows.Err()
}

// updateSource executes an explicit ordinary Source update only. Lifecycle
// invalidation is deliberately published by Refresh through Publisher.
func (s *Store) updateSource(ctx context.Context, value sourceModel.Source, expectedRevision uint64) error {
	if expectedRevision == 0 || value.Revision != expectedRevision+1 || value.RetiredAt != nil {
		return fmt.Errorf("%w: invalid Source update", storeSpec.ErrInvalid)
	}
	discoveryRaw, err := encodeJSON(value.Discovery.Normalized())
	if err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := getActiveRootTx(ctx, tx, value.RootID); err != nil {
		return err
	}
	current, err := getActiveSourceTx(ctx, tx, value.RootID, value.ID)
	if err != nil {
		return err
	}
	if current.Revision != expectedRevision {
		return storeSpec.ErrConflict
	}
	result, err := tx.ExecContext(
		ctx,
		`UPDATE artifact_sources SET display_name = ?, enabled = ?, config_json = ?, discovery_json = ?, revision = ?, modified_at = ? WHERE root_id = ? AND id = ? AND revision = ? AND retired_at IS NULL`,
		value.DisplayName,
		boolInt(value.Enabled),
		[]byte(value.Config),
		discoveryRaw,
		value.Revision,
		timeValue(value.ModifiedAt),
		string(value.RootID),
		string(value.ID),
		expectedRevision,
	)
	if err != nil {
		return sqliteError(err)
	}
	if err := requireOneChanged(result, "Source changed during update"); err != nil {
		return err
	}
	return tx.Commit()
}

// retireSource executes an explicit retirement only. Entity/flow policy must
// issue an aggregate lifecycle publication before invoking this low-level port.
func (s *Store) retireSource(ctx context.Context, value sourceModel.Source, expectedRevision uint64) error {
	if value.RetiredAt == nil || value.Enabled || expectedRevision == 0 || value.Revision != expectedRevision+1 {
		return fmt.Errorf("%w: invalid Source retirement", storeSpec.ErrInvalid)
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := getActiveRootTx(ctx, tx, value.RootID); err != nil {
		return err
	}
	current, err := getActiveSourceTx(ctx, tx, value.RootID, value.ID)
	if err != nil {
		return err
	}
	if current.Revision != expectedRevision {
		return storeSpec.ErrConflict
	}
	if current.RootStorageKey != value.RootStorageKey || current.StorageKey != value.StorageKey ||
		current.Kind != value.Kind {
		return fmt.Errorf("%w: Source retirement changed Source identity", storeSpec.ErrInvalid)
	}
	result, err := tx.ExecContext(
		ctx,
		`UPDATE artifact_sources SET enabled = 0, revision = ?, modified_at = ?, retired_at = ? WHERE root_id = ? AND id = ? AND revision = ? AND retired_at IS NULL`,
		value.Revision,
		timeValue(value.ModifiedAt),
		timeValue(*value.RetiredAt),
		string(value.RootID),
		string(value.ID),
		expectedRevision,
	)
	if err != nil {
		return sqliteError(err)
	}
	if err := requireOneChanged(result, "Source changed during retirement"); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) discardSource(
	ctx context.Context,
	rootID rootModel.RootID,
	id sourceModel.SourceID,
	expectedRevision uint64,
) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := getActiveRootTx(ctx, tx, rootID); err != nil {
		return err
	}
	result, err := tx.ExecContext(
		ctx,
		`DELETE FROM artifact_sources WHERE root_id = ? AND id = ? AND revision = ? AND retired_at IS NULL AND NOT EXISTS (SELECT 1 FROM artifact_artifacts WHERE root_id = ? AND source_id = ?) AND NOT EXISTS (SELECT 1 FROM artifact_source_refresh_state WHERE root_id = ? AND source_id = ?)`,
		string(rootID),
		string(id),
		expectedRevision,
		string(rootID),
		string(id),
		string(rootID),
		string(id),
	)
	if err != nil {
		return sqliteError(err)
	}
	if err := requireOneChanged(result, "Source changed or has synchronized Artifacts before discard"); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) purgeSource(
	ctx context.Context,
	rootID rootModel.RootID,
	id sourceModel.SourceID,
	expectedRevision uint64,
) error {
	result, err := s.db.ExecContext(
		ctx,
		`DELETE FROM artifact_sources WHERE root_id = ? AND id = ? AND revision = ? AND retired_at IS NOT NULL`,
		string(rootID),
		string(id),
		expectedRevision,
	)
	if err != nil {
		return sqliteError(err)
	}
	return requireOneChanged(result, "Source changed, is not retired, or still owns Artifacts")
}

func requireActiveSourceTx(
	ctx context.Context,
	tx *sql.Tx,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
) error {
	_, err := getActiveSourceTx(ctx, tx, rootID, sourceID)
	return err
}

func getActiveSourceTx(
	ctx context.Context,
	tx *sql.Tx,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
) (sourceModel.Source, error) {
	value, err := scanSource(
		tx.QueryRowContext(
			ctx,
			`SELECT `+sourceColumns+` FROM artifact_sources WHERE root_id = ? AND id = ? AND retired_at IS NULL`,
			string(rootID),
			string(sourceID),
		),
	)
	if errors.Is(err, sql.ErrNoRows) {
		return sourceModel.Source{}, fmt.Errorf(
			"%w: Source %q in Root %q",
			storeSpec.ErrSourceNotFound,
			sourceID,
			rootID,
		)
	}
	return value, err
}

type scanner interface{ Scan(dest ...any) error }

func scanSource(row scanner) (sourceModel.Source, error) {
	var id, rootID, rootStorageKey, storageKey, kind, displayName string
	var healthStatus string
	var enabled int
	var config, discoveryRaw, healthDiagnosticsRaw []byte
	var healthSourceRevision, revision uint64
	var healthObservedAt sql.NullInt64
	var createdAt, modifiedAt int64
	var retiredAt sql.NullInt64
	if err := row.Scan(
		&id,
		&rootID,
		&rootStorageKey,
		&storageKey,
		&kind,
		&displayName,
		&enabled,
		&config,
		&discoveryRaw,
		&healthStatus,
		&healthSourceRevision,
		&healthObservedAt,
		&healthDiagnosticsRaw,
		&revision,
		&createdAt,
		&modifiedAt,
		&retiredAt,
	); err != nil {
		return sourceModel.Source{}, err
	}
	var discovery sourceModel.DiscoverySpec
	if err := decodeJSON(discoveryRaw, &discovery); err != nil {
		return sourceModel.Source{}, err
	}
	var healthDiagnostics []diagnostic.Diagnostic
	if err := decodeJSON(healthDiagnosticsRaw, &healthDiagnostics); err != nil {
		return sourceModel.Source{}, err
	}
	health := sourceModel.SourceHealth{
		Status:           sourceModel.SourceHealthStatus(healthStatus),
		ObservedRevision: healthSourceRevision,
		ObservedAt:       parseNullableTime(healthObservedAt),
		Diagnostics:      healthDiagnostics,
	}.Effective(revision)
	if err := health.Validate(); err != nil {
		return sourceModel.Source{}, fmt.Errorf("invalid persisted Source health %q: %w", id, err)
	}
	value := sourceModel.Source{
		ID:             sourceModel.SourceID(id),
		RootID:         rootModel.RootID(rootID),
		RootStorageKey: storeSpec.StorageKey(rootStorageKey),
		StorageKey:     storeSpec.StorageKey(storageKey),
		Kind:           sourceModel.SourceKind(kind),
		DisplayName:    displayName,
		Enabled:        enabled != 0,
		Config:         append([]byte(nil), config...),
		Discovery:      discovery,
		Health:         health,
		Revision:       revision,
		CreatedAt:      parseTime(createdAt),
		ModifiedAt:     parseTime(modifiedAt),
		RetiredAt:      parseNullableTime(retiredAt),
	}
	if err := value.ValidateRead(); err != nil {
		return sourceModel.Source{}, fmt.Errorf("invalid persisted Source %q: %w", id, err)
	}
	return value, nil
}
