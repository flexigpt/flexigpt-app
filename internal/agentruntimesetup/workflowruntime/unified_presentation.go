package workflowruntime

import (
	"sort"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

func buildUnifiedSessionPresentation(
	session workflowsessionRuntime.Session,
) UnifiedSessionPresentation {
	baseSnapshot := basesession.BuildSessionSnapshot(session.Session)
	workflow := workflowsessionRuntime.BuildWorkflowProjection(session)

	output := UnifiedSessionPresentation{
		AuthorityBoundary: workflowsessionRuntime.WorkflowActionAuthorityLocalOnly,
		Timeline:          []UnifiedTimelineItem{},
		Executions:        workflow.Presentations,
		Responses:         workflow.Responses,
		MessageOrigins:    workflow.MessageOrigins,
		MessageUsages:     workflowMessageUsages(session),
		Actions:           []workflowsessionRuntime.WorkflowActionDescriptor{},
		WaitRelations:     []UnifiedWaitRelation{},
	}

	for _, presentation := range workflow.Presentations {
		output.Actions = append(output.Actions, presentation.Actions...)
	}
	output.WaitRelations = workflowBaseWaitRelations(session)

	for index := range baseSnapshot.Session.Conversation.Messages {
		message := baseSnapshot.Session.Conversation.Messages[index]
		output.Timeline = append(output.Timeline, UnifiedTimelineItem{
			Kind:       "message",
			OccurredAt: message.CreatedAt.UnixMilli(),
			TieBreaker: "base:message:" + string(message.ID),
			Message:    &message,
		})
	}
	for index := range session.Timeline {
		activity := session.Timeline[index]
		output.Timeline = append(output.Timeline, UnifiedTimelineItem{
			Kind:       "activity",
			OccurredAt: activity.CreatedAt.UnixMilli(),
			TieBreaker: "workflow:activity:" + string(activity.ID),
			Activity:   &activity,
		})
	}

	sort.Slice(output.Timeline, func(left, right int) bool {
		if output.Timeline[left].OccurredAt != output.Timeline[right].OccurredAt {
			return output.Timeline[left].OccurredAt < output.Timeline[right].OccurredAt
		}
		return output.Timeline[left].TieBreaker < output.Timeline[right].TieBreaker
	})
	return output
}

func workflowMessageUsages(
	session workflowsessionRuntime.Session,
) []UnifiedMessageUsage {
	byMessageID := make(
		map[basesession.MessageID]UnifiedMessageUsage,
	)

	for _, turn := range session.Turns {
		for _, operation := range turn.ModelOperations {
			messageID := operation.AssistantMessageID
			if messageID == "" {
				messageID = assistantMessageIDForOperation(
					session.Conversation.Messages,
					operation.ID,
				)
			}
			if messageID == "" {
				continue
			}

			value := UnifiedMessageUsage{
				MessageID:   messageID,
				OperationID: operation.ID,
			}
			if operation.Usage != nil {
				usage := *operation.Usage
				value.Usage = &usage
			}
			byMessageID[messageID] = value
		}
	}

	output := make(
		[]UnifiedMessageUsage,
		0,
		len(byMessageID),
	)
	for _, message := range session.Conversation.Messages {
		if message.Role != basesession.MessageRoleAssistant {
			continue
		}
		value, found := byMessageID[message.ID]
		if !found {
			continue
		}
		output = append(output, value)
	}
	return output
}

func assistantMessageIDForOperation(
	messages []basesession.ConversationMessage,
	operationID basesession.ModelOperationID,
) basesession.MessageID {
	for _, message := range messages {
		if message.Role == basesession.MessageRoleAssistant &&
			message.ModelOperationID == operationID {
			return message.ID
		}
	}
	return ""
}

func workflowBaseWaitRelations(
	session workflowsessionRuntime.Session,
) []UnifiedWaitRelation {
	output := make([]UnifiedWaitRelation, 0)
	for _, execution := range session.Executions {
		for _, item := range execution.WorkItems {
			if item.Input.BaseTurn == nil ||
				item.Input.BaseTurn.Reference == nil {
				continue
			}
			turnID := item.Input.BaseTurn.Reference.TurnID
			for _, turn := range session.Turns {
				if turn.ID != turnID {
					continue
				}
				for _, wait := range turn.Waits {
					output = append(output, UnifiedWaitRelation{
						BaseTurnID:  turnID,
						BaseWaitID:  wait.ID,
						ExecutionID: execution.ID,
						WorkItemID:  item.ID,
					})
				}
				break
			}
		}
	}
	return output
}
