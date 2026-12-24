package workflowsession

import (
	"testing"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

func TestBuildWorkflowResponsePresentationIncludesResponseID(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	session := Session{
		Conversation: basesession.Conversation{
			Messages: []basesession.ConversationMessage{{
				ID:               "assistant-message",
				CreatedAt:        now,
				Role:             basesession.MessageRoleAssistant,
				ModelOperationID: "operation-1",
				Text:             "answer",
			}},
		},
	}
	turn := basesession.Turn{
		ID:       "turn-1",
		Revision: 4,
		State:    basesession.TurnStateCompleted,
		ModelOperations: []basesession.ModelOperation{{
			ID:           "operation-1",
			State:        basesession.ModelOperationStateCompleted,
			StreamedText: "answer",
		}},
	}

	presentation := BuildWorkflowResponsePresentation(
		session,
		"execution-1",
		"work-1",
		turn,
	)

	if presentation.ResponseID != "operation-1" {
		t.Fatalf("responseID = %q, want %q", presentation.ResponseID, "operation-1")
	}
	if presentation.MessageID != "assistant-message" {
		t.Fatalf("messageID = %q, want %q", presentation.MessageID, "assistant-message")
	}
}

func TestBuildWorkflowMessageOriginsIncludesHistoricalResponse(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	session := Session{
		Conversation: basesession.Conversation{
			Messages: []basesession.ConversationMessage{{
				ID:               "assistant-message",
				CreatedAt:        now,
				Role:             basesession.MessageRoleAssistant,
				ModelOperationID: "operation-1",
				Text:             "answer",
			}},
		},
		Turns: []basesession.Turn{{
			ID: "turn-1",
			ModelOperations: []basesession.ModelOperation{{
				ID:    "operation-1",
				State: basesession.ModelOperationStateCompleted,
			}},
		}},
		Executions: []Execution{{
			ID: "execution-1",
			WorkItems: []WorkItem{{
				ID: "work-1",
				Input: WorkItemPayload{
					BaseTurn: &BaseTurnWork{
						Reference: &BaseTurnReference{
							TurnID:    "turn-1",
							CommandID: "turn-command-1",
							Admitted:  true,
						},
					},
				},
			}},
		}},
	}

	origins := BuildWorkflowMessageOrigins(session)
	if len(origins) != 1 {
		t.Fatalf("origin count = %d, want 1", len(origins))
	}
	if origins[0].MessageID != "assistant-message" ||
		origins[0].ExecutionID != "execution-1" ||
		origins[0].WorkItemID != "work-1" ||
		origins[0].ResponseID != "operation-1" {
		t.Fatalf("unexpected message origin: %+v", origins[0])
	}
}
