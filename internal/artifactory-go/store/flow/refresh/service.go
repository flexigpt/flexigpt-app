package refresh

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"

	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	definitionModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/definition/model"
	refreshModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/refresh/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/ingest"
	sourceModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec/diagnostic"
	"github.com/flexigpt/flexigpt-app/internal/clockutil"
	"github.com/flexigpt/flexigpt-app/internal/cryptoutil"
)

type Service struct {
	sources      source.Runtime
	artifacts    ArtifactReader
	states       StateReader
	discovery    ingest.Scanner
	compiled     ingest.CompiledDocumentRegistrar
	synchronizer ArtifactSynchronizer
	publisher    Repository
	health       HealthReporter
	clock        clockutil.Clock
	policy       root.Policy
}

func NewService(
	sources source.Runtime,
	artifacts ArtifactReader,
	states StateReader,
	discovery ingest.Scanner,
	compiled ingest.CompiledDocumentRegistrar,
	synchronizer ArtifactSynchronizer,
	publisher Repository,
	timeClock clockutil.Clock,
	policy root.Policy,
) (*Service, error) {
	if sources == nil || artifacts == nil || states == nil || discovery == nil || compiled == nil ||
		synchronizer == nil ||
		publisher == nil ||
		timeClock == nil {
		return nil, fmt.Errorf("%w: Source refresh service dependencies are incomplete", storeSpec.ErrInvalid)
	}
	health, supported := publisher.(HealthReporter)
	if !supported {
		return nil, fmt.Errorf(
			"%w: Source refresh publisher does not report Source health",
			storeSpec.ErrInvalid,
		)
	}
	return &Service{
		sources:      sources,
		artifacts:    artifacts,
		states:       states,
		discovery:    discovery,
		compiled:     compiled,
		synchronizer: synchronizer,
		publisher:    publisher,
		health:       health,
		clock:        timeClock,
		policy:       policy,
	}, nil
}

// RefreshRoot reconciles derived catalog state for currently registered
// Sources. It deliberately does not require protected-topology installer
// privilege because it cannot change Source topology or source content.
func (s *Service) RefreshRoot(ctx context.Context, rootID rootModel.RootID) (refreshModel.RefreshRootResult, error) {
	if err := rootID.Validate(); err != nil {
		return refreshModel.RefreshRootResult{}, err
	}
	values, err := s.sources.List(ctx, rootID)
	if err != nil {
		return refreshModel.RefreshRootResult{}, err
	}
	sort.Slice(values, func(left, right int) bool { return values[left].ID < values[right].ID })
	result := refreshModel.RefreshRootResult{RootID: rootID, Sources: make([]refreshModel.RefreshSourceResult, 0)}
	for _, value := range values {
		if !value.Enabled || value.Discovery.Empty() {
			continue
		}
		refreshed, err := s.RefreshSource(ctx, rootID, value.ID)
		if err != nil {
			return refreshModel.RefreshRootResult{}, err
		}
		result.Sources = append(result.Sources, refreshed)
		result.Diagnostics = diagnostic.Append(result.Diagnostics, refreshed.Diagnostics...)
	}
	if err := result.Validate(); err != nil {
		return refreshModel.RefreshRootResult{}, err
	}
	return result.Clone(), nil
}

// RefreshSource reconciles source-derived state only. Protected Source
// topology and package-content mutation remain guarded by Source and
// ManagePackage mutation APIs.
func (s *Service) RefreshSource(
	ctx context.Context,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
) (_ refreshModel.RefreshSourceResult, returnErr error) {
	if err := rootID.Validate(); err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	if err := sourceID.Validate(); err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	value, err := s.sources.Get(ctx, rootID, sourceID)
	if err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	if !value.Enabled {
		return refreshModel.RefreshSourceResult{}, fmt.Errorf(
			"%w: Source %q is disabled",
			storeSpec.ErrConflict,
			sourceID,
		)
	}
	if value.Discovery.Empty() {
		return refreshModel.RefreshSourceResult{}, fmt.Errorf(
			"%w: Source %q has no declaration discovery configuration",
			storeSpec.ErrRefreshRequired,
			sourceID,
		)
	}
	var expectedRefreshRevision uint64
	var previous *refreshModel.State
	previousState, stateErr := s.states.GetRefreshState(ctx, rootID, sourceID)
	switch {
	case stateErr == nil:
		value := previousState.Clone()
		previous = &value
		expectedRefreshRevision = previousState.Revision
	case errors.Is(stateErr, storeSpec.ErrRefreshStateNotFound):
	default:
		return refreshModel.RefreshSourceResult{}, stateErr
	}
	snapshot, err := source.OpenDiscoverySnapshot(ctx, s.sources, value)
	if err != nil {
		if errors.Is(err, storeSpec.ErrSourceUnavailable) {
			return s.unavailableRefreshResult(ctx, value, previous)
		}
		return refreshModel.RefreshSourceResult{}, err
	}
	snapshotOpen := true
	defer func() {
		if snapshotOpen {
			returnErr = errors.Join(
				returnErr,
				snapshot.Close(),
			)
		}
	}()
	sourceGeneration := snapshot.Generation()
	discovered, err := s.discovery.Discover(ctx, value, snapshot)
	if err != nil {
		if errors.Is(err, storeSpec.ErrSourceUnavailable) {
			return s.unavailableRefreshResult(ctx, value, previous)
		}
		return refreshModel.RefreshSourceResult{}, err
	}
	existing, err := s.artifacts.ListBySource(ctx, rootID, sourceID)
	if err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	synchronization, err := s.synchronizer.Synchronize(
		ctx,
		rootID,
		value,
		discovered.Observations,
		discovered.SeenLocators,
		existing,
	)
	if err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	if err := snapshot.Confirm(ctx); err != nil {
		if errors.Is(err, storeSpec.ErrSourceUnavailable) {
			return s.unavailableRefreshResult(ctx, value, previous)
		}
		return refreshModel.RefreshSourceResult{}, err
	}
	closeErr := snapshot.Close()
	snapshotOpen = false
	if closeErr != nil {
		if errors.Is(closeErr, storeSpec.ErrSourceUnavailable) {
			return s.unavailableRefreshResult(ctx, value, previous)
		}
		return refreshModel.RefreshSourceResult{}, closeErr
	}
	discoveryFingerprint, err := value.Discovery.Fingerprint()
	if err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	decoderFingerprint, err := s.discovery.DecoderFingerprint()
	if err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	definitions, err := definitionsFromObservations(discovered.Observations)
	if err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	publication := Publication{
		RootID:                  rootID,
		SourceID:                sourceID,
		ExpectedSourceRevision:  value.Revision,
		ExpectedRefreshRevision: expectedRefreshRevision,
		SourceGeneration:        sourceGeneration,
		DiscoveryFingerprint:    discoveryFingerprint,
		DecoderFingerprint:      decoderFingerprint,
		Definitions:             definitions,
		ArtifactCreates:         synchronization.Creates,
		ArtifactUpdates:         synchronization.Updates,
		Diagnostics:             diagnostic.Append(discovered.Diagnostics, synchronization.Diagnostics...),
		RefreshedAt:             clockutil.NowUTC(s.clock),
	}
	published, err := s.publisher.Publish(ctx, publication)
	if err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	if err := published.Validate(); err != nil {
		return refreshModel.RefreshSourceResult{}, fmt.Errorf(
			"%w: refresh publisher returned invalid state: %w",
			storeSpec.ErrInvalid,
			err,
		)
	}
	result := refreshModel.RefreshSourceResult{
		RootID:   rootID,
		SourceID: sourceID,
		Outcome:  refreshModel.RefreshOutcomeRefreshed,
		State:    &published,
		HasState: true,
		Health: sourceModel.SourceHealth{
			Status:           sourceModel.SourceHealthStatusCurrent,
			ObservedRevision: value.Revision,
			ObservedAt:       pointerRefreshTime(published.RefreshedAt),
		},
		Diagnostics: append([]diagnostic.Diagnostic(nil), publication.Diagnostics...),
		Candidates:  discovered.Candidates,
	}
	for _, value := range synchronization.Creates {
		result.CreatedArtifacts = append(result.CreatedArtifacts, value.ID)
	}
	for _, value := range synchronization.Updates {
		result.UpdatedArtifacts = append(result.UpdatedArtifacts, value.ArtifactID)
		switch value.State {
		case artifactModel.StateMissing:
			result.MissingArtifacts = append(result.MissingArtifacts, value.ArtifactID)
		case artifactModel.StateInvalid:
			result.InvalidArtifacts = append(result.InvalidArtifacts, value.ArtifactID)
		case artifactModel.StateIncompatible:
			result.IncompatibleArtifacts = append(result.IncompatibleArtifacts, value.ArtifactID)
		default:
		}
	}
	if err := result.Validate(); err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	return result.Clone(), nil
}

func (s *Service) InspectSource(
	ctx context.Context,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
) (refreshModel.Inspection, error) {
	if err := rootID.Validate(); err != nil {
		return refreshModel.Inspection{}, err
	}
	if err := sourceID.Validate(); err != nil {
		return refreshModel.Inspection{}, err
	}
	value, err := s.sources.Get(ctx, rootID, sourceID)
	if err != nil {
		return refreshModel.Inspection{}, err
	}
	result, err := s.InspectSourceMetadata(ctx, value)
	if err != nil {
		return refreshModel.Inspection{}, err
	}

	// Content callers must still observe a physical generation change when
	// admission metadata is stale. IsCurrent remains false for that metadata
	// drift, while IsContentCurrent can safely report byte freshness.
	return s.inspectSourceGeneration(ctx, value, result)
}

func (s *Service) InspectSourceMetadata(
	ctx context.Context,
	value sourceModel.Source,
) (refreshModel.Inspection, error) {
	state, err := s.states.GetRefreshState(ctx, value.RootID, value.ID)
	if err != nil {
		return refreshModel.Inspection{}, err
	}
	discoveryFingerprint, err := value.Discovery.Fingerprint()
	if err != nil {
		return refreshModel.Inspection{}, err
	}
	decoderFingerprint, err := s.discovery.DecoderFingerprint()
	if err != nil {
		return refreshModel.Inspection{}, err
	}
	return refreshModel.Inspection{
		State:                 state,
		SourceRevisionChanged: state.SourceRevision != value.Revision,
		DiscoveryChanged:      state.DiscoveryFingerprint != discoveryFingerprint,
		DecoderChanged:        state.DecoderFingerprint != decoderFingerprint,
	}, nil
}

func (s *Service) inspectSourceGeneration(
	ctx context.Context,
	value sourceModel.Source,
	result refreshModel.Inspection,
) (refreshModel.Inspection, error) {
	snapshot, err := source.OpenDiscoverySnapshot(ctx, s.sources, value)
	if err != nil {
		return refreshModel.Inspection{}, err
	}
	generation := snapshot.Generation()
	confirmErr := snapshot.Confirm(ctx)
	closeErr := snapshot.Close()
	if err := errors.Join(confirmErr, closeErr); err != nil {
		return refreshModel.Inspection{}, err
	}
	result.SourceGenerationChanged = result.State.SourceGeneration != generation
	return result.Clone(), nil
}

func (s *Service) unavailableRefreshResult(
	ctx context.Context,
	value sourceModel.Source,
	previous *refreshModel.State,
) (refreshModel.RefreshSourceResult, error) {
	if s == nil || s.health == nil {
		return refreshModel.RefreshSourceResult{}, storeSpec.ErrClosed
	}

	observedAt := clockutil.NowUTC(s.clock)
	health := sourceModel.SourceHealth{
		Status:           sourceModel.SourceHealthStatusUnavailable,
		ObservedRevision: value.Revision,
		ObservedAt:       &observedAt,
		Diagnostics: []diagnostic.Diagnostic{{
			Severity: diagnostic.SeverityWarning,
			Code:     "artifact.source-unavailable",
			Message:  "the Source could not be read; committed Artifacts remain last-known state",
		}},
	}
	if err := s.health.RecordSourceHealth(
		context.WithoutCancel(ctx),
		value.RootID,
		value.ID,
		health,
	); err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}

	result := refreshModel.RefreshSourceResult{
		RootID:      value.RootID,
		SourceID:    value.ID,
		Outcome:     refreshModel.RefreshOutcomeSourceUnavailable,
		Health:      health,
		Diagnostics: diagnostic.Clone(health.Diagnostics),
	}
	if previous != nil {
		sc := previous.Clone()
		result.State = &sc
		result.HasState = true
	}
	if err := result.Validate(); err != nil {
		return refreshModel.RefreshSourceResult{}, err
	}
	return result.Clone(), nil
}

func pointerRefreshTime(value time.Time) *time.Time {
	copyValue := value.UTC()
	return &copyValue
}

func definitionsFromObservations(observations []ingest.Observation) ([]definitionModel.Definition, error) {
	seen := make(map[cryptoutil.Digest]struct{})
	output := make([]definitionModel.Definition, 0)
	for _, observation := range observations {
		if observation.State != ingest.ObservationValid {
			continue
		}
		if observation.Definition == nil {
			return nil, fmt.Errorf("%w: valid Source observation has no Definition", storeSpec.ErrInvalid)
		}
		if _, duplicate := seen[observation.Definition.Digest]; duplicate {
			continue
		}
		seen[observation.Definition.Digest] = struct{}{}
		output = append(output, observation.Definition.Clone())
	}
	sort.Slice(output, func(left, right int) bool { return output[left].Digest < output[right].Digest })
	return output, nil
}
