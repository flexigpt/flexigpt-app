package sessionstore

import (
	"testing"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

func TestBaseCheckpointDoesNotRestoreDiscardedTurns(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	current := basesession.Session{
		Revision:  100,
		UpdatedAt: now,
		Conversation: basesession.Conversation{
			Epoch: 1,
		},
		Turns: []basesession.Turn{
			{ID: "earlier"},
			{ID: "discarded"},
		},
	}
	incoming := basesession.Session{
		Revision:  101,
		UpdatedAt: now.Add(time.Second),
		Conversation: basesession.Conversation{
			Epoch: 2,
		},
		Turns: []basesession.Turn{
			{ID: "earlier"},
			{ID: "replacement"},
		},
	}

	got := mergeBaseSessions(current, incoming)
	if len(got.Turns) != 2 ||
		got.Turns[0].ID != "earlier" ||
		got.Turns[1].ID != "replacement" {
		t.Fatalf("discarded turns were restored: %+v", got.Turns)
	}

	stale := current
	stale.Revision = 1000
	got = mergeBaseSessions(incoming, stale)
	if got.Conversation.Epoch != 2 ||
		len(got.Turns) != 2 ||
		got.Turns[1].ID != "replacement" {
		t.Fatalf("old epoch replaced the edited branch: %+v", got)
	}
}
