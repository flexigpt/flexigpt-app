package model

import (
	"fmt"

	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	sourceModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec/diagnostic"
)

type RefreshOutcome string

const (
	RefreshOutcomeRefreshed         RefreshOutcome = "refreshed"
	RefreshOutcomeSourceUnavailable RefreshOutcome = "source-unavailable"
)

func (o RefreshOutcome) normalized() RefreshOutcome {
	if o == "" {
		return RefreshOutcomeRefreshed
	}
	return o
}

// RefreshSourceResult is the Store-owned result of one Source refresh.
//
// It belongs outside basespec/source because Artifact imports SourceBinding
// from basespec/source. Keeping result values here avoids an import cycle.
type RefreshSourceResult struct {
	RootID   rootModel.RootID     `json:"rootID"`
	SourceID sourceModel.SourceID `json:"sourceID"`
	Outcome  RefreshOutcome       `json:"outcome"`

	// State remains the most recent successfully published refresh state.
	// It is absent when a Source has never refreshed successfully.
	State    *State `json:"state,omitempty"`
	HasState bool   `json:"hasState,omitempty"`

	Health                sourceModel.SourceHealth   `json:"health"`
	CreatedArtifacts      []artifactModel.ArtifactID `json:"createdArtifacts,omitempty"`
	UpdatedArtifacts      []artifactModel.ArtifactID `json:"updatedArtifacts,omitempty"`
	MissingArtifacts      []artifactModel.ArtifactID `json:"missingArtifacts,omitempty"`
	InvalidArtifacts      []artifactModel.ArtifactID `json:"invalidArtifacts,omitempty"`
	IncompatibleArtifacts []artifactModel.ArtifactID `json:"incompatibleArtifacts,omitempty"`
	Diagnostics           []diagnostic.Diagnostic    `json:"diagnostics,omitempty"`
	Candidates            int                        `json:"candidates"`
}

func (r RefreshSourceResult) IsRefreshed() bool {
	return r.Outcome.normalized() == RefreshOutcomeRefreshed
}

func (r RefreshSourceResult) Validate() error {
	rootID, sourceID := r.sourceIdentity()
	if err := rootID.Validate(); err != nil {
		return err
	}
	if err := sourceID.Validate(); err != nil {
		return err
	}
	if err := r.Health.Normalized().Validate(); err != nil {
		return fmt.Errorf("source refresh health: %w", err)
	}

	switch r.Outcome.normalized() {
	case RefreshOutcomeRefreshed:
		if !r.hasPublishedState() {
			return fmt.Errorf(
				"%w: successful Source refresh has no published state",
				storeSpec.ErrInvalid,
			)
		}
		if err := r.State.Validate(); err != nil {
			return err
		}
		if r.State.RootID != rootID || r.State.SourceID != sourceID {
			return fmt.Errorf(
				"%w: source refresh state identity differs from result identity",
				storeSpec.ErrInvalid,
			)
		}

	case RefreshOutcomeSourceUnavailable:
		if r.Health.Normalized().Status != sourceModel.SourceHealthStatusUnavailable {
			return fmt.Errorf(
				"%w: unavailable Source refresh has another health status",
				storeSpec.ErrInvalid,
			)
		}
		if r.hasPublishedState() {
			if err := r.State.Validate(); err != nil {
				return err
			}
			if r.State.RootID != rootID || r.State.SourceID != sourceID {
				return fmt.Errorf(
					"%w: prior Source refresh state identity differs from result identity",
					storeSpec.ErrInvalid,
				)
			}
		}

	default:
		return fmt.Errorf("%w: unsupported Source refresh outcome %q", storeSpec.ErrInvalid, r.Outcome)
	}
	if r.Candidates < 0 {
		return fmt.Errorf(
			"%w: source refresh candidate count cannot be negative",
			storeSpec.ErrInvalid,
		)
	}
	if err := diagnostic.Validate(r.Diagnostics); err != nil {
		return err
	}

	created := make(map[artifactModel.ArtifactID]struct{})
	for _, artifactID := range r.CreatedArtifacts {
		if err := artifactID.Validate(); err != nil {
			return err
		}
		if _, duplicate := created[artifactID]; duplicate {
			return fmt.Errorf(
				"%w: Source refresh repeats created Artifact %q",
				storeSpec.ErrInvalid,
				artifactID,
			)
		}
		created[artifactID] = struct{}{}
	}

	updated := make(map[artifactModel.ArtifactID]struct{})
	for _, artifactID := range r.UpdatedArtifacts {
		if err := artifactID.Validate(); err != nil {
			return err
		}
		if _, duplicate := updated[artifactID]; duplicate {
			return fmt.Errorf(
				"%w: Source refresh repeats updated Artifact %q",
				storeSpec.ErrInvalid,
				artifactID,
			)
		}
		if _, createdNow := created[artifactID]; createdNow {
			return fmt.Errorf(
				"%w: Source refresh Artifact %q is both created and updated",
				storeSpec.ErrInvalid,
				artifactID,
			)
		}
		updated[artifactID] = struct{}{}
	}

	stateChanged := make(map[artifactModel.ArtifactID]struct{})
	for _, group := range [][]artifactModel.ArtifactID{
		r.MissingArtifacts,
		r.InvalidArtifacts,
		r.IncompatibleArtifacts,
	} {
		for _, artifactID := range group {
			if err := artifactID.Validate(); err != nil {
				return err
			}
			if _, changed := updated[artifactID]; !changed {
				return fmt.Errorf(
					"%w: Source refresh state change %q is not an Artifact update",
					storeSpec.ErrInvalid,
					artifactID,
				)
			}
			if _, duplicate := stateChanged[artifactID]; duplicate {
				return fmt.Errorf(
					"%w: Source refresh repeats Artifact state change %q",
					storeSpec.ErrInvalid,
					artifactID,
				)
			}
			stateChanged[artifactID] = struct{}{}
		}
	}
	return nil
}

func (r RefreshSourceResult) Clone() RefreshSourceResult {
	output := r
	sc := r.State.Clone()
	output.State = &sc
	output.Health = r.Health.Clone()
	output.CreatedArtifacts = append(
		[]artifactModel.ArtifactID(nil),
		r.CreatedArtifacts...,
	)
	output.UpdatedArtifacts = append(
		[]artifactModel.ArtifactID(nil),
		r.UpdatedArtifacts...,
	)
	output.MissingArtifacts = append(
		[]artifactModel.ArtifactID(nil),
		r.MissingArtifacts...,
	)
	output.InvalidArtifacts = append(
		[]artifactModel.ArtifactID(nil),
		r.InvalidArtifacts...,
	)
	output.IncompatibleArtifacts = append(
		[]artifactModel.ArtifactID(nil),
		r.IncompatibleArtifacts...,
	)
	output.Diagnostics = diagnostic.Clone(r.Diagnostics)
	return output
}

type RefreshRootResult struct {
	RootID      rootModel.RootID        `json:"rootID"`
	Sources     []RefreshSourceResult   `json:"sources"`
	Diagnostics []diagnostic.Diagnostic `json:"diagnostics,omitempty"`
}

func (r RefreshRootResult) Validate() error {
	if err := r.RootID.Validate(); err != nil {
		return err
	}
	if err := diagnostic.Validate(r.Diagnostics); err != nil {
		return err
	}

	seen := make(map[sourceModel.SourceID]struct{}, len(r.Sources))
	for index, result := range r.Sources {
		if err := result.Validate(); err != nil {
			return fmt.Errorf(
				"root refresh Sources[%d]: %w",
				index,
				err,
			)
		}
		resultRootID, resultSourceID := result.sourceIdentity()
		if resultRootID != r.RootID {
			return fmt.Errorf(
				"%w: Source refresh belongs to another Root",
				storeSpec.ErrInvalid,
			)
		}
		if _, duplicate := seen[resultSourceID]; duplicate {
			return fmt.Errorf(
				"%w: Root refresh repeats Source %q",
				storeSpec.ErrInvalid,
				resultSourceID,
			)
		}
		seen[resultSourceID] = struct{}{}
	}
	return nil
}

func (r RefreshRootResult) Clone() RefreshRootResult {
	output := r
	output.Sources = make(
		[]RefreshSourceResult,
		len(r.Sources),
	)
	for index, value := range r.Sources {
		output.Sources[index] = value.Clone()
	}
	output.Diagnostics = diagnostic.Clone(r.Diagnostics)
	return output
}

func (r RefreshSourceResult) sourceIdentity() (
	rootModel.RootID,
	sourceModel.SourceID,
) {
	rootID := r.RootID
	sourceID := r.SourceID
	if rootID == "" {
		rootID = r.State.RootID
	}
	if sourceID == "" {
		sourceID = r.State.SourceID
	}
	return rootID, sourceID
}

func (r RefreshSourceResult) hasPublishedState() bool {
	return r.HasState ||
		r.State.RootID != "" ||
		r.State.SourceID != ""
}
