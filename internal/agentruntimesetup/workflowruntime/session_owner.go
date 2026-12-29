package workflowruntime

import (
	"context"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// SessionOwnerReadRequest is a controller routing boundary. It is not an
// authorization contract.
type SessionOwnerReadRequest struct {
	SessionID basesession.SessionID    `json:"sessionID"`
	Owner     basesession.SessionOwner `json:"owner,omitempty"`
}

func (s *SessionService) GetOwnedSessionReadResult(
	ctx context.Context,
	request SessionOwnerReadRequest,
) (UnifiedSessionReadResult, error) {
	expectedOwner := basesession.NormalizeSessionOwner(request.Owner)

	result, err := s.GetSessionReadResult(ctx, request.SessionID)
	if err != nil || result.Snapshot == nil {
		return result, err
	}
	if result.Snapshot.Owner != expectedOwner {
		return UnifiedSessionReadResult{
			State:   UnifiedSessionReadStateUnavailable,
			Message: "session owner does not match requested owner",
		}, nil
	}
	return result, nil
}

func (s *SessionService) SaveNextTurnInput(
	ctx context.Context,
	command basesession.SaveNextTurnInputCommand,
) (*SessionCommandReceipt, error) {
	receipt, err := s.base.SaveNextTurnInput(ctx, command)
	receipt, err = s.baseCommandResult(ctx, receipt, err)
	return receiptFromBase(receipt), err
}
