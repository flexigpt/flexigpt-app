package session

import (
	"context"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

type ModelOperationPreparationRequest struct {
	SessionID            basesession.SessionID
	TurnID               basesession.TurnID
	OperationID          basesession.ModelOperationID
	Configuration        SessionConfiguration
	History              []TranscriptMessage
	Current              TranscriptMessage
	ContinuationRevision basesession.Revision
}

func RequirePreparedOperation(
	value basesession.OperationPreparation,
) error {
	if value.State != basesession.PreparationStatePrepared || value.Private == nil {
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
	) (basesession.OperationPreparation, error)
}
