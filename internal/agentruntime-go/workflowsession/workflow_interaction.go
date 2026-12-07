package workflowsession

import (
	"errors"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// WorkflowInteraction is the durable, read-only foreground interaction
// boundary exposed to Workflow expressions through the `interaction` value.
//
// BaseSession remains authoritative for conversation mutation, Turns, and
// provider protocol state. Workflow stores this captured projection only to
// evaluate its admitted program deterministically.
type WorkflowInteraction struct {
	Message      *basesession.ConversationMessage  `json:"message,omitempty"`
	Conversation *basesession.ConversationBoundary `json:"conversation,omitempty"`
	History      []basesession.ConversationMessage `json:"history,omitempty"`
}

func (v WorkflowInteraction) Validate() error {
	if v.Conversation != nil {
		if v.Conversation.MessageID == "" {
			return errors.New(
				"workflow interaction conversation boundary has no message identity",
			)
		}
		if err := basesession.ValidateID(
			"workflow interaction conversation message ID",
			string(v.Conversation.MessageID),
		); err != nil {
			return err
		}
	}
	if v.Message != nil {
		if err := basesession.ValidateConversationMessage(*v.Message); err != nil {
			return fmt.Errorf("workflow interaction message: %w", err)
		}
		if v.Message.ID == "" {
			return errors.New("workflow interaction message has no identity")
		}
	}
	if v.Conversation != nil && v.Message != nil &&
		v.Conversation.MessageID != v.Message.ID {
		return errors.New(
			"workflow interaction message differs from its conversation boundary",
		)
	}

	seen := make(map[basesession.MessageID]struct{}, len(v.History))
	for index := range v.History {
		message := v.History[index]
		if err := basesession.ValidateConversationMessage(message); err != nil {
			return fmt.Errorf(
				"workflow interaction history message %d: %w",
				index,
				err,
			)
		}
		if message.ID == "" {
			return errors.New("workflow interaction history message has no identity")
		}
		if _, duplicate := seen[message.ID]; duplicate {
			return errors.New("workflow interaction history message is duplicated")
		}
		seen[message.ID] = struct{}{}
	}

	return nil
}

func cloneWorkflowInteraction(
	value *WorkflowInteraction,
) *WorkflowInteraction {
	if value == nil {
		return nil
	}

	output := jsonutil.CloneJSONInValue(*value)
	if value.Message != nil {
		message := jsonutil.CloneJSONInValue(*value.Message)
		output.Message = &message
	}
	if value.Conversation != nil {
		boundary := *value.Conversation
		output.Conversation = &boundary
	}
	return &output
}
