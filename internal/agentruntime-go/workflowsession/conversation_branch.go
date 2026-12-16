package workflowsession

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// discardConversationBranchLocked removes every Workflow-owned record that
// belongs to the conversation branch beginning at replaceMessageID.
//
// The replacement command creates a new branch. Old executions, submissions,
// publications, activities, waits, bindings, and command receipts are not
// retained as cancellation history.
func (r *Runtime) discardConversationBranchLocked(
	session *Session,
	replaceMessageID basesession.MessageID,
) {
	if r == nil || session == nil || replaceMessageID == "" {
		return
	}

	discardedMessages, cutoff := workflowConversationBranchCut(
		session,
		replaceMessageID,
	)
	discardedExecutions := workflowBranchExecutionIDs(
		session,
		discardedMessages,
		cutoff,
	)
	if len(discardedExecutions) == 0 {
		r.discardWorkflowBranchSubmissionsLocked(
			session,
			discardedExecutions,
			discardedMessages,
		)
		r.discardWorkflowBranchCommandsLocked(
			session,
			discardedExecutions,
			discardedMessages,
		)
		return
	}

	for _, execution := range session.Executions {
		if _, discard := discardedExecutions[execution.ID]; !discard {
			continue
		}
		r.discardWorkflowExecutionRuntimeStateLocked(
			session.ID,
			execution,
		)
	}

	nextExecutions := make([]Execution, 0, len(session.Executions))
	for _, execution := range session.Executions {
		if _, discard := discardedExecutions[execution.ID]; discard {
			continue
		}
		nextExecutions = append(nextExecutions, execution)
	}
	session.Executions = nextExecutions

	for executionIndex := range session.Executions {
		execution := &session.Executions[executionIndex]
		execution.ChildExecutionIDs = slices.DeleteFunc(
			execution.ChildExecutionIDs,
			func(id ExecutionID) bool {
				_, discard := discardedExecutions[id]
				return discard
			},
		)
		execution.ChannelForwards = slices.DeleteFunc(
			execution.ChannelForwards,
			func(forward ChannelForward) bool {
				_, discard := discardedExecutions[forward.TargetExecutionID]
				return discard
			},
		)
		for frameIndex := range execution.ProgramFrames {
			frame := &execution.ProgramFrames[frameIndex]
			frame.ChildExecutionIDs = slices.DeleteFunc(
				frame.ChildExecutionIDs,
				func(id ExecutionID) bool {
					_, discard := discardedExecutions[id]
					return discard
				},
			)
		}
	}

	r.discardWorkflowBranchSubmissionsLocked(
		session,
		discardedExecutions,
		discardedMessages,
	)
	r.discardWorkflowBranchPublicationsLocked(
		session,
		discardedExecutions,
	)
	r.discardWorkflowBranchTimelineLocked(
		session,
		discardedExecutions,
	)
	r.discardWorkflowBranchOwnershipLocked(
		session,
		discardedExecutions,
	)
	r.discardWorkflowBranchTriggerOccurrencesLocked(
		session,
		discardedExecutions,
	)
	r.discardWorkflowBranchCommandsLocked(
		session,
		discardedExecutions,
		discardedMessages,
	)

	if session.ForegroundExecutionID != "" &&
		mutableSessionExecution(
			session,
			session.ForegroundExecutionID,
		) == nil {
		session.ForegroundExecutionID = ""
	}
	if session.ForegroundSubmissionID != "" &&
		mutableSessionSubmission(
			session,
			session.ForegroundSubmissionID,
		) == nil {
		session.ForegroundSubmissionID = ""
	}
}

func workflowConversationBranchCut(
	session *Session,
	replaceMessageID basesession.MessageID,
) (map[basesession.MessageID]struct{}, time.Time) {
	messages := make(map[basesession.MessageID]struct{})
	if session == nil {
		return messages, time.Time{}
	}

	for index := range session.Conversation.Messages {
		if session.Conversation.Messages[index].ID != replaceMessageID {
			continue
		}

		cutoff := session.Conversation.Messages[index].CreatedAt
		for _, message := range session.Conversation.Messages[index:] {
			if message.ID != "" {
				messages[message.ID] = struct{}{}
			}
		}
		return messages, cutoff
	}

	// A stale Workflow projection can race the Base admission. Retain the
	// requested identity so executions directly owned by that input are still
	// removed. SessionService synchronizes Base before this path normally runs.
	messages[replaceMessageID] = struct{}{}
	return messages, time.Time{}
}

func workflowBranchExecutionIDs(
	session *Session,
	discardedMessages map[basesession.MessageID]struct{},
	cutoff time.Time,
) map[ExecutionID]struct{} {
	output := make(map[ExecutionID]struct{})
	if session == nil {
		return output
	}

	for _, execution := range session.Executions {
		_, inputDiscarded := func() (struct{}, bool) {
			if execution.Origin == nil {
				return struct{}{}, false
			}
			return struct{}{}, containsDiscardedMessage(
				discardedMessages,
				execution.Origin.InputMessageID,
			)
		}()
		if inputDiscarded ||
			(!cutoff.IsZero() &&
				!execution.CreatedAt.Before(cutoff)) {
			output[execution.ID] = struct{}{}
		}
	}

	for changed := true; changed; {
		changed = false
		for _, execution := range session.Executions {
			if _, selected := output[execution.ID]; selected &&
				execution.ParentExecutionID != "" {
				if _, parentSelected := output[execution.ParentExecutionID]; !parentSelected {
					output[execution.ParentExecutionID] = struct{}{}
					changed = true
				}
			}
			if execution.ParentExecutionID == "" {
				continue
			}
			if _, parentSelected := output[execution.ParentExecutionID]; parentSelected {
				if _, selected := output[execution.ID]; !selected {
					output[execution.ID] = struct{}{}
					changed = true
				}
			}
		}
	}
	return output
}

func containsDiscardedMessage(
	values map[basesession.MessageID]struct{},
	id basesession.MessageID,
) bool {
	_, found := values[id]
	return found
}

func (r *Runtime) discardWorkflowExecutionRuntimeStateLocked(
	sessionID basesession.SessionID,
	execution Execution,
) {
	r.cancelExecutionDueTimesLocked(execution)
	r.forgetExecutionBaseTurnDispatchesLocked(sessionID, execution.ID)

	for _, item := range execution.WorkItems {
		if cancel := r.cancels[item.ID]; cancel != nil {
			cancel()
			delete(r.cancels, item.ID)
		}
		delete(r.privateBindings, item.ID)
		r.cancelResourceWaitLocked(item.ID)
		r.cancelRetryLocked(item.ID)
	}
	for _, wait := range execution.Waits {
		r.cancelWaitResolutionLocked(wait.ID)
		r.cancelWaitDeadlineLocked(wait.ID)
		delete(r.privateWaits, wait.ID)
	}

	delete(r.closedExecutionBindings, execution.ID)
	prefix := string(execution.ID) + lifecycleKeySeparator
	for key := range r.closedFrameBindings {
		if strings.HasPrefix(key, prefix) {
			delete(r.closedFrameBindings, key)
		}
	}

	if closer, found := r.deps.Binder.(ExecutionBindingCloser); found &&
		closer != nil {
		executionID := execution.ID
		r.launchAsync(
			"workflow discarded branch binding cleanup",
			func() {
				_ = closer.CloseExecutionBinding(
					context.WithoutCancel(r.lifecycleCtx),
					executionID,
				)
			},
			nil,
		)
	}
}

func (r *Runtime) forgetExecutionBaseTurnDispatchesLocked(
	sessionID basesession.SessionID,
	executionID ExecutionID,
) {
	for key := range r.baseTurnAdmissions {
		if key.sessionID == sessionID && key.executionID == executionID {
			delete(r.baseTurnAdmissions, key)
		}
	}
	for key := range r.baseTurnControlDeliveries {
		if key.sessionID == sessionID && key.executionID == executionID {
			delete(r.baseTurnControlDeliveries, key)
		}
	}
}

func (r *Runtime) discardWorkflowBranchSubmissionsLocked(
	session *Session,
	executions map[ExecutionID]struct{},
	messages map[basesession.MessageID]struct{},
) {
	if session == nil {
		return
	}

	next := make([]SessionSubmission, 0, len(session.Submissions))
	for _, submission := range session.Submissions {
		if workflowSubmissionBelongsToDiscardedBranch(
			submission,
			executions,
			messages,
		) {
			continue
		}
		next = append(next, submission)
	}
	session.Submissions = next
}

func workflowSubmissionBelongsToDiscardedBranch(
	submission SessionSubmission,
	executions map[ExecutionID]struct{},
	messages map[basesession.MessageID]struct{},
) bool {
	if _, found := executions[submission.ExecutionID]; found {
		return true
	}
	if containsDiscardedMessage(messages, submission.Origin.InputMessageID) {
		return true
	}
	if submission.PreparedInput != nil &&
		containsDiscardedMessage(
			messages,
			submission.PreparedInput.Current.ID,
		) {
		return true
	}
	return false
}

func (r *Runtime) discardWorkflowBranchPublicationsLocked(
	session *Session,
	executions map[ExecutionID]struct{},
) {
	if session == nil {
		return
	}
	session.Publications = slices.DeleteFunc(
		session.Publications,
		func(publication ConversationPublication) bool {
			_, discard := executions[publication.ExecutionID]
			return discard
		},
	)
}

func (r *Runtime) discardWorkflowBranchTimelineLocked(
	session *Session,
	executions map[ExecutionID]struct{},
) {
	if session == nil {
		return
	}
	session.Timeline = slices.DeleteFunc(
		session.Timeline,
		func(activity Activity) bool {
			_, discard := executions[activity.ExecutionID]
			return discard
		},
	)
}

func (r *Runtime) discardWorkflowBranchOwnershipLocked(
	session *Session,
	executions map[ExecutionID]struct{},
) {
	if session == nil {
		return
	}

	session.ConversationOwnership = slices.DeleteFunc(
		session.ConversationOwnership,
		func(value ConversationOwnershipState) bool {
			if _, discard := executions[value.Owner.ExecutionID]; discard {
				return true
			}
			if value.PreviousOwner == nil {
				return false
			}
			_, discard := executions[value.PreviousOwner.ExecutionID]
			return discard
		},
	)
}

func (r *Runtime) discardWorkflowBranchTriggerOccurrencesLocked(
	session *Session,
	executions map[ExecutionID]struct{},
) {
	if session == nil {
		return
	}

	for registrationIndex := range session.Triggers {
		registration := &session.Triggers[registrationIndex]
		removed := make(map[TriggerOccurrenceID]struct{})
		occurrences := make(
			[]TriggerOccurrence,
			0,
			len(registration.Occurrences),
		)
		for _, occurrence := range registration.Occurrences {
			if _, discard := executions[occurrence.ExecutionID]; discard {
				removed[occurrence.ID] = struct{}{}
				continue
			}
			occurrences = append(occurrences, occurrence)
		}
		registration.Occurrences = occurrences
		registration.Queue = slices.DeleteFunc(
			registration.Queue,
			func(id TriggerOccurrenceID) bool {
				_, discard := removed[id]
				return discard
			},
		)
	}
}

func (r *Runtime) discardWorkflowBranchCommandsLocked(
	session *Session,
	executions map[ExecutionID]struct{},
	messages map[basesession.MessageID]struct{},
) {
	if session == nil {
		return
	}

	session.WorkflowCommands = slices.DeleteFunc(
		session.WorkflowCommands,
		func(record CommandRecord) bool {
			if _, discard := executions[record.Receipt.ExecutionID]; discard {
				return true
			}
			for _, messageID := range record.Receipt.MessageIDs {
				if containsDiscardedMessage(messages, messageID) {
					return true
				}
			}
			return false
		},
	)
}
