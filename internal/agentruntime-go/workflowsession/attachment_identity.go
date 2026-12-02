package workflowsession

import (
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
)

func (r *Runtime) allocateAttachmentMessageIdentity() (
	ActivityID,
	time.Time,
) {
	return ActivityID(r.newID()), r.now()
}

func attachmentStorageOwner(
	sessionID SessionID,
	messageID ActivityID,
	createdAt time.Time,
) attachmentRuntime.AttachmentStorageOwner {
	return attachmentRuntime.AttachmentStorageOwner{
		Namespace: "session",
		ParentID:  string(sessionID),
		ItemID:    string(messageID),
		CreatedAt: createdAt.UTC(),
	}
}
