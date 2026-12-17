package workflowsession

import (
	"testing"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

func TestBranchDeletionPreservesEarlierInputAndNewSubmission(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	session := Session{
		Conversation: basesession.Conversation{
			Messages: []basesession.ConversationMessage{
				{ID: "earlier", CreatedAt: now},
				{ID: "edited", CreatedAt: now},
				{ID: "later", CreatedAt: now},
			},
		},
		Executions: []Execution{
			{
				ID:        "earlier-execution",
				CreatedAt: now,
				Origin: &WorkflowExecutionOrigin{
					InputMessageID: "earlier",
				},
			},
			{
				ID:        "discarded-execution",
				CreatedAt: now,
				Origin: &WorkflowExecutionOrigin{
					InputMessageID: "edited",
				},
			},
			{
				ID:                "discarded-child",
				ParentExecutionID: "discarded-execution",
				CreatedAt:         now.Add(-time.Hour),
			},
		},
		Submissions: []SessionSubmission{
			{
				CommandID:   "old-submit",
				ExecutionID: "discarded-execution",
				Origin: WorkflowExecutionOrigin{
					InputMessageID: "edited",
				},
			},
			{
				CommandID:   "new-submit",
				ExecutionID: "new-execution",
				Origin: WorkflowExecutionOrigin{
					InputMessageID: "replacement",
				},
			},
		},
		ForegroundSubmissionID: "new-submit",
	}
	discarded, _ := discardWorkflowConversationBranch(&session, "edited")
	if len(discarded) != 2 {
		t.Fatalf("unexpected discarded executions: %+v", discarded)
	}
	if len(session.Executions) != 1 ||
		session.Executions[0].ID != "earlier-execution" {
		t.Fatalf("earlier execution was not preserved: %+v", session.Executions)
	}
	if len(session.Submissions) != 1 ||
		session.Submissions[0].CommandID != "new-submit" ||
		session.ForegroundSubmissionID != "new-submit" {
		t.Fatalf("replacement submission was removed: %+v", session.Submissions)
	}
}

func TestDiscardedChildDoesNotDeleteEarlierParent(t *testing.T) {
	session := Session{
		Executions: []Execution{
			{
				ID: "parent",
				Origin: &WorkflowExecutionOrigin{
					InputMessageID: "earlier",
				},
			},
			{
				ID:                "child",
				ParentExecutionID: "parent",
				Origin: &WorkflowExecutionOrigin{
					InputMessageID: "edited",
				},
			},
		},
	}
	got := workflowBranchExecutionIDs(
		&session,
		map[basesession.MessageID]struct{}{"edited": {}},
		time.Time{},
	)
	if _, removed := got["parent"]; removed {
		t.Fatal("branch deletion travelled upward into earlier work")
	}
	if _, removed := got["child"]; !removed {
		t.Fatal("discarded child was retained")
	}
}
