package model

import (
	"fmt"
	"time"

	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec/diagnostic"
)

// SourceHealthStatus describes the latest physical observation of one Source.
// Artifact state remains committed catalog evidence. Source health reports
// whether that evidence can currently be refreshed.
type SourceHealthStatus string

const (
	SourceHealthStatusUnknown     SourceHealthStatus = "unknown"
	SourceHealthStatusCurrent     SourceHealthStatus = "current"
	SourceHealthStatusStale       SourceHealthStatus = "stale"
	SourceHealthStatusUnavailable SourceHealthStatus = "unavailable"
)

// SourceHealth is source-level observation state. It is deliberately separate
// from Artifact state because a temporarily inaccessible Source does not prove
// that every Artifact from that Source is missing.
type SourceHealth struct {
	Status SourceHealthStatus `json:"status"`

	// ObservedRevision is the Source revision observed by the last health
	// publication. A later Source configuration or discovery change makes the
	// projected health stale until a refresh succeeds.
	ObservedRevision uint64                  `json:"observedRevision,omitempty"`
	ObservedAt       *time.Time              `json:"observedAt,omitempty"`
	Diagnostics      []diagnostic.Diagnostic `json:"diagnostics,omitempty"`
}

func (h SourceHealth) Normalized() SourceHealth {
	output := h.Clone()
	if output.Status == "" {
		output.Status = SourceHealthStatusUnknown
	}
	return output
}

// Effective derives stale status when Source metadata advanced after the last
// observation. Stale is a projection status and is not persisted directly.
func (h SourceHealth) Effective(sourceRevision uint64) SourceHealth {
	output := h.Normalized()
	if output.Status != SourceHealthStatusUnknown &&
		output.ObservedRevision != sourceRevision {
		output.Status = SourceHealthStatusStale
	}
	return output
}

func (h SourceHealth) Validate() error {
	value := h.Normalized()
	if err := diagnostic.Validate(value.Diagnostics); err != nil {
		return err
	}

	switch value.Status {
	case SourceHealthStatusUnknown:
		if value.ObservedRevision != 0 ||
			value.ObservedAt != nil ||
			len(value.Diagnostics) != 0 {
			return fmt.Errorf(
				"%w: unknown Source health cannot retain observation evidence",
				storeSpec.ErrInvalid,
			)
		}

	case SourceHealthStatusCurrent:
		if value.ObservedRevision == 0 ||
			value.ObservedAt == nil ||
			value.ObservedAt.IsZero() ||
			len(value.Diagnostics) != 0 {
			return fmt.Errorf(
				"%w: current Source health requires clean observation evidence",
				storeSpec.ErrInvalid,
			)
		}

	case SourceHealthStatusUnavailable:
		if value.ObservedRevision == 0 ||
			value.ObservedAt == nil ||
			value.ObservedAt.IsZero() ||
			len(value.Diagnostics) == 0 {
			return fmt.Errorf(
				"%w: unavailable Source health requires observation diagnostics",
				storeSpec.ErrInvalid,
			)
		}

	case SourceHealthStatusStale:
		if value.ObservedRevision == 0 ||
			value.ObservedAt == nil ||
			value.ObservedAt.IsZero() {
			return fmt.Errorf(
				"%w: stale Source health requires prior observation evidence",
				storeSpec.ErrInvalid,
			)
		}

	default:
		return fmt.Errorf(
			"%w: invalid Source health status %q",
			storeSpec.ErrInvalid,
			value.Status,
		)
	}
	return nil
}

func (h SourceHealth) Clone() SourceHealth {
	output := h
	if h.ObservedAt != nil {
		value := h.ObservedAt.UTC()
		output.ObservedAt = &value
	}
	output.Diagnostics = diagnostic.Clone(h.Diagnostics)
	return output
}
