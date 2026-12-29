package workflowruntime

import (
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

func pendingInputCommandIDForSubmit(
	session basesession.Session,
	input SubmitInput,
) (basesession.CommandID, error) {
	if !input.UsePendingInput {
		return "", nil
	}
	if input.Message != nil {
		return "", errors.New(
			"saved next-turn input cannot be combined with a submitted message",
		)
	}
	if session.PendingInput == nil {
		return "", errors.New("saved next-turn input is unavailable")
	}
	return session.PendingInput.CommandID, nil
}
