package refresh

import (
	"context"
	"errors"
	"fmt"

	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source"
	sourceModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
)

func EnsureSourceCurrent(
	ctx context.Context,
	refreshes API,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
) error {
	inspection, err := refreshes.InspectSource(ctx, rootID, sourceID)
	if err == nil && inspection.IsCurrent() {
		return nil
	}
	if err != nil &&
		!errors.Is(err, storeSpec.ErrRefreshStateNotFound) {
		return err
	}

	result, err := refreshes.RefreshSource(ctx, rootID, sourceID)
	if err != nil {
		return err
	}
	if !result.IsRefreshed() {
		return fmt.Errorf(
			"%w: Source %q is unavailable",
			storeSpec.ErrSourceUnavailable,
			sourceID,
		)
	}
	return nil
}

// EnsureSourceContentCurrent refreshes only when the physical Source
// generation is stale. Discovery, decoder, schema, and other admission
// metadata drift does not require a content refresh.
func EnsureSourceContentCurrent(
	ctx context.Context,
	refreshes API,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
) error {
	inspection, err := refreshes.InspectSource(ctx, rootID, sourceID)
	if err == nil && inspection.IsContentCurrent() {
		return nil
	}
	if err != nil &&
		!errors.Is(err, storeSpec.ErrRefreshStateNotFound) {
		return err
	}

	result, err := refreshes.RefreshSource(ctx, rootID, sourceID)
	if err != nil {
		return err
	}
	if !result.IsRefreshed() {
		return fmt.Errorf(
			"%w: Source %q is unavailable",
			storeSpec.ErrSourceUnavailable,
			sourceID,
		)
	}
	return nil
}

type DiscoveryReconciler func(
	current sourceModel.DiscoverySpec,
	desired sourceModel.DiscoverySpec,
) sourceModel.DiscoverySpec

type EnsureAndRefreshSourceRequest struct {
	RootID rootModel.RootID
	Draft  sourceModel.Draft

	ReconcileDiscovery DiscoveryReconciler
}

func EnsureAndRefreshSource(
	ctx context.Context,
	sources source.API,
	refreshes API,
	request EnsureAndRefreshSourceRequest,
) (sourceModel.Summary, error) {
	if sources == nil || refreshes == nil {
		return sourceModel.Summary{}, fmt.Errorf(
			"%w: Source lifecycle dependencies are incomplete",
			storeSpec.ErrInvalid,
		)
	}

	if err := request.RootID.Validate(); err != nil {
		return sourceModel.Summary{}, err
	}

	draft := request.Draft
	if !draft.Enabled || draft.Discovery.Empty() {
		return sourceModel.Summary{}, fmt.Errorf(
			"%w: Source lifecycle requires an enabled Source with discovery",
			storeSpec.ErrInvalid,
		)
	}
	draft.Discovery = draft.Discovery.Normalized()
	if err := draft.Discovery.Validate(); err != nil {
		return sourceModel.Summary{}, err
	}

	summary, _, err := sources.Ensure(ctx, request.RootID, draft)
	if err != nil {
		return sourceModel.Summary{}, err
	}

	desired := draft.Discovery
	if request.ReconcileDiscovery != nil {
		desired = request.ReconcileDiscovery(
			summary.Discovery.Clone(),
			desired,
		)
	}
	desired = desired.Normalized()
	if err := desired.Validate(); err != nil {
		return sourceModel.Summary{}, err
	}

	if !summary.Enabled ||
		summary.DisplayName != draft.DisplayName ||
		!summary.Discovery.Equal(desired) {
		summary, err = sources.Update(
			ctx,
			request.RootID,
			summary.ID,
			sourceModel.Update{
				ExpectedRevision: summary.Revision,
				DisplayName:      draft.DisplayName,
				Enabled:          true,
				Discovery:        &desired,
			},
		)
		if err != nil {
			return sourceModel.Summary{}, err
		}
	}

	if _, err := refreshes.RefreshSource(
		ctx,
		request.RootID,
		summary.ID,
	); err != nil {
		return sourceModel.Summary{}, err
	}

	// A degraded unavailable refresh is represented in persisted Source health
	// rather than as a synthetic successful catalog generation.
	return sources.Get(ctx, request.RootID, summary.ID)
}
