package basesession

import (
	"testing"
	"time"
)

func TestReplacementBoundaryIgnoresDiscardedSuffixRevision(t *testing.T) {
	session := Session{
		Conversation: Conversation{
			Epoch:    4,
			Revision: 100,
			Messages: []ConversationMessage{
				{ID: "previous", Role: MessageRoleUser},
				{ID: "edited", Role: MessageRoleUser},
				{ID: "streamed-answer", Role: MessageRoleAssistant},
			},
		},
	}
	prepared := PreparedConversationInput{
		Boundary: ConversationBoundary{
			Epoch:     4,
			Revision:  20,
			MessageID: "older-suffix-tail",
		},
		ReplaceMessageID: "edited",
		Current: ConversationMessage{
			ID:   "replacement",
			Role: MessageRoleUser,
		},
	}

	if err := requireConversationInputBoundary(
		&session,
		prepared.Boundary,
		prepared.ReplaceMessageID,
	); err != nil {
		t.Fatal(err)
	}
	result := preparedConversationInputResultBoundary(prepared)
	if result.Epoch != 5 || result.Revision != 1 ||
		result.MessageID != "replacement" {
		t.Fatalf("unexpected replacement boundary: %+v", result)
	}

	session.Conversation.Epoch++
	if err := requireConversationInputBoundary(
		&session,
		prepared.Boundary,
		prepared.ReplaceMessageID,
	); err == nil {
		t.Fatal("another branch replacement must invalidate preparation")
	}
}

func TestConversationTurnPrefixPreservesEarlierOperations(t *testing.T) {
	turn := Turn{
		ID:                     "turn",
		State:                  TurnStateRunning,
		ActiveModelOperationID: "later-operation",
		Continuation: Continuation{
			Text: "stale draft",
		},
		ModelOperations: []ModelOperation{
			{
				ID:      "earlier-operation",
				Current: ConversationMessage{ID: "earlier-message"},
			},
			{
				ID:      "later-operation",
				Current: ConversationMessage{ID: "edited-message"},
			},
		},
		ToolCalls: []ToolCall{
			{
				ID:                    "earlier-tool",
				OriginOperationID:     "earlier-operation",
				ConsumedByOperationID: "later-operation",
				Results: []ToolResult{
					{ID: "earlier-result", Text: "preserved"},
				},
			},
			{
				ID:                "later-tool",
				OriginOperationID: "later-operation",
			},
		},
		Apps: []AppInstance{
			{ID: "earlier-app", OriginOperationID: "earlier-operation"},
			{ID: "later-app", OriginOperationID: "later-operation"},
		},
	}

	got := conversationTurnPrefix(turn, 1)
	if len(got.ModelOperations) != 1 ||
		got.ModelOperations[0].ID != "earlier-operation" {
		t.Fatalf("operation prefix was not preserved: %+v", got.ModelOperations)
	}
	if len(got.ToolCalls) != 1 ||
		got.ToolCalls[0].Results[0].Text != "preserved" ||
		got.ToolCalls[0].ConsumedByOperationID != "" {
		t.Fatalf("earlier tool facts were not preserved: %+v", got.ToolCalls)
	}
	if len(got.Apps) != 1 || got.Apps[0].ID != "earlier-app" {
		t.Fatalf("unexpected retained Apps: %+v", got.Apps)
	}
	if got.ActiveModelOperationID != "" ||
		got.Continuation.Text != "" ||
		got.State != TurnStateCompleted {
		t.Fatalf("discarded live state remains: %+v", got)
	}
}

func TestExactEarlierMessageIdentityWinsOverEqualTimestamp(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	turn := Turn{
		CreatedAt: now,
		State:     TurnStateCompleted,
		ModelOperations: []ModelOperation{
			{Current: ConversationMessage{ID: "earlier"}},
		},
	}
	if turnBelongsToDiscardedConversationBranch(
		turn,
		map[MessageID]struct{}{"edited": {}},
		now,
	) {
		t.Fatal("an earlier turn was selected only because timestamps are equal")
	}
}

func TestRecoveryResolutionReturnsToPending(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	turn := Turn{
		ID:    "turn",
		State: TurnStateWaiting,
		Waits: []Wait{
			{
				ID:     "recovery",
				Kind:   WaitKindRecovery,
				Status: WaitStatusResolving,
			},
		},
	}
	normalizeRecoveredTurn(&turn, now)
	if turn.Waits[0].Status != WaitStatusPending {
		t.Fatalf("recovery resolution remains stuck: %s", turn.Waits[0].Status)
	}
}
