package sqlite

import (
	"context"
	"database/sql"
	"fmt"

	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	sourceModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
)

// RecordSourceHealth records a failed physical observation without changing
// Source identity, Source revision, Artifact state, or last successful refresh
// evidence. A later successful refresh replaces this health record atomically.
func (p *Publisher) RecordSourceHealth(
	ctx context.Context,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
	health sourceModel.SourceHealth,
) error {
	if p == nil || p.store == nil {
		return storeSpec.ErrClosed
	}
	if err := rootID.Validate(); err != nil {
		return err
	}
	if err := sourceID.Validate(); err != nil {
		return err
	}

	health = health.Normalized()
	if health.Status != sourceModel.SourceHealthStatusUnavailable {
		return fmt.Errorf(
			"%w: recorded Source health must be unavailable",
			storeSpec.ErrInvalid,
		)
	}
	if err := health.Validate(); err != nil {
		return err
	}

	tx, err := p.store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := getActiveRootTx(ctx, tx, rootID); err != nil {
		return err
	}
	current, err := getActiveSourceTx(ctx, tx, rootID, sourceID)
	if err != nil {
		return err
	}
	if current.Revision != health.ObservedRevision {
		return storeSpec.ErrConflict
	}
	if err := updateSourceHealthTx(
		ctx,
		tx,
		rootID,
		sourceID,
		current.Revision,
		health,
	); err != nil {
		return err
	}
	return tx.Commit()
}

func updateSourceHealthTx(
	ctx context.Context,
	tx *sql.Tx,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
	expectedSourceRevision uint64,
	health sourceModel.SourceHealth,
) error {
	health = health.Normalized()
	if health.Status != sourceModel.SourceHealthStatusCurrent &&
		health.Status != sourceModel.SourceHealthStatusUnavailable {
		return fmt.Errorf(
			"%w: persisted Source health status %q is unsupported",
			storeSpec.ErrInvalid,
			health.Status,
		)
	}
	if health.ObservedRevision != expectedSourceRevision {
		return fmt.Errorf(
			"%w: Source health observation revision does not match Source revision",
			storeSpec.ErrInvalid,
		)
	}
	if err := health.Validate(); err != nil {
		return err
	}

	diagnostics, err := encodeJSON(health.Diagnostics)
	if err != nil {
		return err
	}
	result, err := tx.ExecContext(
		ctx,
		`UPDATE artifact_sources
		 SET health_status = ?,
		     health_source_revision = ?,
		     health_observed_at = ?,
		     health_diagnostics_json = ?
		 WHERE root_id = ?
		   AND id = ?
		   AND revision = ?
		   AND retired_at IS NULL`,
		string(health.Status),
		health.ObservedRevision,
		nullableTime(health.ObservedAt),
		diagnostics,
		string(rootID),
		string(sourceID),
		expectedSourceRevision,
	)
	if err != nil {
		return sqliteError(err)
	}
	return requireOneChanged(result, "Source changed during health publication")
}
