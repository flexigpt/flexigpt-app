package session

import (
	"context"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

type ModelOperationPreparationRequest struct {
	SessionID            basesession.SessionID
	RunID                basesession.TurnID
	OperationID          basesession.ModelOperationID
	Configuration        SessionConfiguration
	History              []TranscriptMessage
	Current              TranscriptMessage
	ContinuationRevision basesession.Revision
}

func RequirePreparedOperation(
	value OperationPreparation,
) error {
	if value.State != PreparationStatePrepared || value.Private == nil {
		return fmt.Errorf(
			"prepared operation %q is unavailable",
			value.Fingerprint,
		)
	}
	return nil
}

type ModelOperationPreparer interface {
	PrepareModelOperation(
		ctx context.Context,
		request ModelOperationPreparationRequest,
	) (OperationPreparation, error)
}

type OperationPreparationFailureError struct {
	Code    string
	Message string
	Summary OperationResolutionSummary
	Cause   error
}

func (failure *OperationPreparationFailureError) Error() string {
	if failure == nil {
		return ""
	}
	if failure.Message != "" {
		return failure.Message
	}
	if failure.Cause != nil {
		return failure.Cause.Error()
	}
	return "model operation preparation failed"
}

func (failure *OperationPreparationFailureError) Unwrap() error {
	if failure == nil {
		return nil
	}
	return failure.Cause
}
