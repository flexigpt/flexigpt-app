package workflowsession

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	maximumCoordinationRecords = 65_536
	maximumCoordinationBytes   = 32 << 20
	workflowSessionCompletion  = "workflowsession-completion"
)

type eventWaitOutput struct {
	ID          string                  `json:"id"`
	Type        string                  `json:"type"`
	Name        string                  `json:"name,omitempty"`
	Source      string                  `json:"source,omitempty"`
	Data        jsonutil.CanonicalValue `json:"data"`
	Correlation jsonutil.CanonicalValue `json:"correlation,omitempty"`
	Time        time.Time               `json:"time"`
}

type channelWaitOutput struct {
	ID          string                  `json:"id"`
	Sequence    uint64                  `json:"sequence"`
	Channel     string                  `json:"channel"`
	Kind        string                  `json:"kind,omitempty"`
	Data        jsonutil.CanonicalValue `json:"data"`
	Correlation jsonutil.CanonicalValue `json:"correlation,omitempty"`
	Time        time.Time               `json:"time"`
}

func workflowEventWaitOutput(
	signal ExecutionSignal,
) eventWaitOutput {
	return eventWaitOutput{
		ID:          signal.ID,
		Type:        signal.Name,
		Name:        signal.Name,
		Source:      signal.Source,
		Data:        signal.Data.Clone(),
		Correlation: signal.Correlation.Clone(),
		Time:        signal.CreatedAt,
	}
}

func mutableExecutionSignal(
	execution *Execution,
	source string,
	id string,
) *ExecutionSignal {
	if execution == nil {
		return nil
	}
	for index := range execution.Signals {
		if execution.Signals[index].Source == source &&
			execution.Signals[index].ID == id {
			return &execution.Signals[index]
		}
	}
	return nil
}

func mutableChannelMessage(
	execution *Execution,
	channelName string,
	messageID string,
) *ChannelMessage {
	if execution == nil {
		return nil
	}
	for channelIndex := range execution.Channels {
		if execution.Channels[channelIndex].Name != channelName {
			continue
		}
		for messageIndex := range execution.Channels[channelIndex].Messages {
			if execution.Channels[channelIndex].Messages[messageIndex].ID == messageID {
				return &execution.Channels[channelIndex].Messages[messageIndex]
			}
		}
	}
	return nil
}

type completionWaitOutput struct {
	WorkItemID  WorkItemID              `json:"workItemID,omitempty"`
	FrameID     ProgramFrameID          `json:"frameID,omitempty"`
	ExecutionID ExecutionID             `json:"executionID,omitempty"`
	Output      jsonutil.CanonicalValue `json:"output,omitempty"`
}

func canonicalValuesEqual(left, right jsonutil.CanonicalValue) bool {
	return bytes.Equal(left, right)
}

func containsWaitID(values []basesession.WaitID, want basesession.WaitID) bool {
	return slices.Contains(values, want)
}

func waitMatchesEvent(
	wait Wait,
	event jsonutil.CanonicalValue,
	source string,
	data jsonutil.CanonicalValue,
	correlation jsonutil.CanonicalValue,
) bool {
	if wait.Request.EventSource != "" &&
		wait.Request.EventSource != source {
		return false
	}
	if len(wait.Request.Correlation) != 0 &&
		!canonicalValuesEqual(wait.Request.Correlation, correlation) {
		return false
	}
	if err := validateWorkflowSchema(wait.Request.DataSchema, data); err != nil {
		return false
	}
	if err := validateWorkflowSchema(
		wait.Request.CorrelationSchema,
		correlation,
	); err != nil {
		return false
	}
	if wait.Request.Filter == nil {
		return true
	}
	matched, err := wait.Request.Filter.Matches(event)
	return err == nil && matched
}

func (r *Runtime) resolveReadyWaitLocked(
	session *Session,
	execution *Execution,
	waitID basesession.WaitID,
) error {
	wait := mutableWait(execution, waitID)
	if wait == nil || wait.Status != WaitStatusPending {
		return nil
	}
	executionID := execution.ID
	reacquirePendingWait := func() (*Wait, bool) {
		current := mutableSessionExecution(session, executionID)
		if current == nil {
			return nil, false
		}
		execution = current
		value := mutableWait(execution, waitID)
		return value, value != nil && value.Status == WaitStatusPending
	}

	switch wait.Request.Kind {
	case WaitKindEvent:
		for _, signal := range execution.Signals {
			if err := r.wakeEventWaitsLocked(session, execution, signal); err != nil {
				return err
			}
			if _, pending := reacquirePendingWait(); !pending {
				return nil
			}
		}

	case WaitKindChannel:
		for _, channel := range execution.Channels {
			if channel.Name != wait.Request.Channel {
				continue
			}
			for _, message := range channel.Messages {
				if err := r.wakeChannelWaitsLocked(session, execution, message); err != nil {
					return err
				}
				if _, pending := reacquirePendingWait(); !pending {
					return nil
				}
			}
		}

	case WaitKindChild:
		if wait.Request.Completion == nil {
			return errors.New("completion wait has no completion handle")
		}
		handle := *wait.Request.Completion
		if handle.WorkItemID != "" {
			item := executionWorkItem(*execution, handle.WorkItemID)
			if item != nil && item.State.Terminal() {
				r.wakeCompletionWorkWaitsLocked(session, execution, *item)
			}
		}
		if _, pending := reacquirePendingWait(); !pending {
			return nil
		}
		if handle.FrameID != "" {
			frame := mutableFrame(execution, handle.FrameID)
			if frame != nil && frame.Status.Terminal() {
				r.wakeCompletionFrameWaitsLocked(session, execution, *frame)
			}
		}
		if _, pending := reacquirePendingWait(); !pending {
			return nil
		}
		if handle.ExecutionID != "" {
			child := mutableSessionExecution(session, handle.ExecutionID)
			if child != nil && child.State.Terminal() {
				r.wakeCompletionExecutionWaitsLocked(session, *child)
			}
		}
	default:
	}

	return nil
}

func (r *Runtime) dispatchEmit(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		return
	}
	item := mutableWorkItem(execution, workItemID)
	if item == nil ||
		item.State != WorkItemStateReady ||
		item.Type != WorkItemTypeEmit ||
		execution.State.Terminal() ||
		!r.dispatchAllowedForWorkLocked(*execution, *item) {
		return
	}
	if item.Input.Emit == nil {
		execution = r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateBlocked,
			&SanitizedError{
				Code:     "emit_payload_missing",
				Category: ErrorCategoryValidation,
				Message:  "emit work item has no payload",
			},
			true,
		)
		if execution != nil {
			_ = r.commitTerminalMutationLocked(
				ctx,
				session,
				execution.ID,
				checkpointReasonEmitBlocked,
				RuntimeEventWorkChanged,
			)
		}
		return
	}

	previous := jsonutil.CloneJSONInValue(*session)
	item.State = WorkItemStateBinding
	item.UpdatedAt = r.now()
	r.touchExecutionLocked(session, execution)

	bound := BoundWork{
		SemanticBinding: SemanticBinding{
			Version:           "workflowsession-coordination/v1",
			TargetFingerprint: "emit:" + string(item.ID),
			BoundAt:           r.now(),
		},
	}
	if err := r.startDispatchedLocked(ctx, session, execution, item, bound); err != nil {
		*session = previous
		return
	}

	receipt, signal, channelMessage, emitErr := r.applyEmitLocked(
		execution,
		*item.Input.Emit,
		item.ID,
	)
	if emitErr != nil {
		r.finishWorkLocked(
			session,
			execution,
			item,
			activeAttempt(execution, item.ID),
			WorkExecutionResult{
				Error: &SanitizedError{
					Code:     "emit_failed",
					Category: ErrorCategoryExecution,
					Message:  emitErr.Error(),
				},
				Confirmed: true,
			},
		)
	} else {
		value := jsonutil.MustCanonicalValue(receipt)
		r.finishWorkLocked(
			session,
			execution,
			item,
			activeAttempt(execution, item.ID),
			WorkExecutionResult{
				Output: &WorkItemOutput{
					Value: value,
					Emit:  &receipt,
					Receipt: &ExternalReceipt{
						System:      "workflowsession-coordination",
						Reference:   receipt.ID,
						ConfirmedAt: receipt.AcceptedAt,
					},
				},
				Confirmed: true,
			},
		)
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return
		}

		switch {
		case signal != nil:
			if err := r.acceptSignalForSubscriptionsLocked(
				execution,
				*signal,
			); err != nil {
				*session = previous
				return
			}
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return
			}
			if err := r.wakeEventWaitsLocked(session, execution, *signal); err != nil {
				*session = previous
				return
			}
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return
			}
		case channelMessage != nil:
			if err := r.wakeChannelWaitsLocked(
				session,
				execution,
				*channelMessage,
			); err != nil {
				*session = previous
				return
			}
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return
			}
			if err := r.forwardChannelMessageLocked(
				session,
				execution,
				*channelMessage,
			); err != nil {
				*session = previous
				return
			}
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return
			}
		}
	}

	_ = r.commitTerminalMutationLocked(
		ctx,
		session,
		executionID,
		checkpointReasonEmitFinished,
		RuntimeEventWorkChanged,
	)
}

func (r *Runtime) applyEmitLocked(
	execution *Execution,
	payload EmitWork,
	workItemID WorkItemID,
) (EmitReceipt, *ExecutionSignal, *ChannelMessage, error) {
	if execution == nil {
		return EmitReceipt{}, nil, nil, errors.New("execution is unavailable")
	}
	if !payload.Data.Valid() || !payload.Correlation.Valid() {
		return EmitReceipt{}, nil, nil, errors.New("emit payload is not canonical JSON")
	}
	if err := validateWorkflowSchema(payload.DataSchema, payload.Data); err != nil {
		return EmitReceipt{}, nil, nil, fmt.Errorf("validate emit data: %w", err)
	}
	if err := validateWorkflowSchema(
		payload.CorrelationSchema,
		payload.Correlation,
	); err != nil {
		return EmitReceipt{}, nil, nil, fmt.Errorf(
			"validate emit correlation: %w",
			err,
		)
	}
	switch {
	case payload.Destination.Channel == "" &&
		payload.Destination.Event == "":
		return EmitReceipt{}, nil, nil, errors.New("emit destination is required")
	case payload.Destination.Channel != "" &&
		payload.Destination.Event != "":
		return EmitReceipt{}, nil, nil, errors.New("emit destination is ambiguous")
	}

	if receipt, found := findEmitReceipt(
		*execution,
		payload.Destination,
		payload.DeduplicationKey,
	); found {
		return receipt, nil, nil, nil
	}
	if len(execution.EmitReceipts) >= maximumCoordinationRecords {
		return EmitReceipt{}, nil, nil, errors.New("execution emit receipt limit exceeded")
	}
	now := r.now()
	receipt := EmitReceipt{
		ID:               string(workItemID),
		Destination:      payload.Destination,
		DeduplicationKey: payload.DeduplicationKey,
		AcceptedAt:       now,
	}

	switch {
	case payload.Destination.Channel != "":
		maxMessages, maxBytes := channelRetentionLimits(payload)
		channel, err := mutableChannelLog(
			execution,
			payload.Destination.Channel,
			maxMessages,
			maxBytes,
		)
		if err != nil {
			return EmitReceipt{}, nil, nil, err
		}
		if channel.Bytes == 0 && len(channel.Messages) != 0 {
			channel.Bytes = channelBytes(*channel)
		}
		if len(channel.Messages) >= channel.MaxMessages {
			return EmitReceipt{}, nil, nil, errors.New("channel retention limit exceeded")
		}
		if channel.Bytes+len(payload.Data)+len(payload.Correlation) > channel.MaxBytes {
			return EmitReceipt{}, nil, nil, errors.New("channel byte limit exceeded")
		}
		item := mutableWorkItem(execution, workItemID)
		if item == nil {
			return EmitReceipt{}, nil, nil, errors.New(
				"emit WorkItem is unavailable",
			)
		}
		if err := r.reserveMessageBudgetForWorkLocked(
			execution,
			item,
			len(payload.Data)+len(payload.Correlation),
		); err != nil {
			return EmitReceipt{}, nil, nil, err
		}

		channel.NextSequence++
		message := ChannelMessage{
			ID:               string(workItemID),
			Sequence:         channel.NextSequence,
			Channel:          channel.Name,
			Kind:             payload.Kind,
			Data:             payload.Data.Clone(),
			Correlation:      payload.Correlation.Clone(),
			DeduplicationKey: payload.DeduplicationKey,
			CreatedAt:        now,
			OwnerWorkItemID:  workItemID,
			OwnerFrameID:     item.FrameID,
		}
		channel.Messages = append(channel.Messages, message)
		channel.Bytes += len(message.Data) + len(message.Correlation)
		receipt.Sequence = message.Sequence
		execution.EmitReceipts = append(execution.EmitReceipts, receipt)
		return receipt, nil, &message, nil

	case payload.Destination.Event != "":
		if len(execution.Signals) >= maximumCoordinationRecords {
			return EmitReceipt{}, nil, nil, errors.New("execution signal retention limit exceeded")
		}
		item := mutableWorkItem(execution, workItemID)
		if item == nil {
			return EmitReceipt{}, nil, nil, errors.New(
				"emit WorkItem is unavailable",
			)
		}
		if err := r.reserveEventBudgetForWorkLocked(
			execution,
			item,
			len(payload.Data)+len(payload.Correlation),
		); err != nil {
			return EmitReceipt{}, nil, nil, err
		}
		signal := ExecutionSignal{
			ID:              "emit:" + string(workItemID),
			Name:            payload.Destination.Event,
			Source:          firstNonEmpty(payload.EventSource, "workflow"),
			Data:            payload.Data.Clone(),
			Correlation:     payload.Correlation.Clone(),
			CreatedAt:       now,
			OwnerWorkItemID: workItemID,
			OwnerFrameID:    item.FrameID,
		}
		execution.Signals = append(execution.Signals, signal)
		execution.EmitReceipts = append(execution.EmitReceipts, receipt)
		return receipt, &signal, nil, nil
	}

	return EmitReceipt{}, nil, nil, errors.New("emit destination is unavailable")
}

func findEmitReceipt(
	execution Execution,
	destination EmitDestination,
	deduplicationKey string,
) (EmitReceipt, bool) {
	if strings.TrimSpace(deduplicationKey) == "" {
		return EmitReceipt{}, false
	}
	for _, receipt := range execution.EmitReceipts {
		if receipt.DeduplicationKey != deduplicationKey {
			continue
		}
		if receipt.Destination == destination {
			return receipt, true
		}
	}
	return EmitReceipt{}, false
}

func channelRetentionLimits(payload EmitWork) (maxMessages, maxBytes int) {
	maxMessages = maximumCoordinationRecords
	if payload.MaxMessages > 0 && payload.MaxMessages < maxMessages {
		maxMessages = payload.MaxMessages
	}

	maxBytes = maximumCoordinationBytes
	if payload.MaxBytes > 0 && payload.MaxBytes < maxBytes {
		maxBytes = payload.MaxBytes
	}
	return maxMessages, maxBytes
}

func mutableChannelLog(
	execution *Execution,
	name string,
	maxMessages int,
	maxBytes int,
) (*ChannelLog, error) {
	if execution == nil || strings.TrimSpace(name) == "" {
		return nil, errors.New("channel name is required")
	}
	if maxMessages < 1 || maxBytes < 1 {
		return nil, errors.New("channel retention facts are invalid")
	}
	for index := range execution.Channels {
		//nolint:gocritic // Nested If ok.
		if execution.Channels[index].Name == name {
			channel := &execution.Channels[index]
			switch {
			case channel.MaxMessages == 0:
				channel.MaxMessages = maxMessages
			case channel.MaxMessages != maxMessages:
				return nil, errors.New("channel message retention facts changed")
			}
			switch {
			case channel.MaxBytes == 0:
				channel.MaxBytes = maxBytes
			case channel.MaxBytes != maxBytes:
				return nil, errors.New("channel byte retention facts changed")
			}
			if channel.Bytes == 0 && len(channel.Messages) != 0 {
				channel.Bytes = channelBytes(*channel)
			}
			return &execution.Channels[index], nil
		}
	}
	execution.Channels = append(execution.Channels, ChannelLog{
		Name:        name,
		MaxMessages: maxMessages,
		MaxBytes:    maxBytes,
		Messages:    []ChannelMessage{},
	})
	return &execution.Channels[len(execution.Channels)-1], nil
}

func channelBytes(channel ChannelLog) int {
	total := 0
	for _, message := range channel.Messages {
		total += len(message.Data) + len(message.Correlation)
	}
	return total
}

func (r *Runtime) wakeEventWaitsLocked(
	session *Session,
	execution *Execution,
	signal ExecutionSignal,
) error {
	if session == nil || execution == nil {
		return errors.New("event wait owner is unavailable")
	}

	executionID := execution.ID
	waitIDs := make([]basesession.WaitID, 0, len(execution.Waits))
	for _, wait := range execution.Waits {
		waitIDs = append(waitIDs, wait.ID)
	}
	for _, waitID := range waitIDs {
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return errors.New("event wait execution disappeared")
		}
		currentSignal := mutableExecutionSignal(
			execution,
			signal.Source,
			signal.ID,
		)
		if currentSignal == nil {
			return errors.New("event signal is unavailable")
		}
		wait := mutableWait(execution, waitID)
		if wait == nil ||
			wait.Status != WaitStatusPending ||
			wait.Request.Kind != WaitKindEvent ||
			wait.Request.Signal != currentSignal.Name {
			continue
		}
		consumption, subscriptionBound := subscriptionConsumptionForWait(
			execution,
			*wait,
		)
		if wait.Request.Consume {
			if subscriptionBound &&
				signalConsumedBySubscription(*currentSignal, consumption) {
				continue
			}
			if wait.Request.Subscription == "" &&
				containsWaitID(currentSignal.ConsumedBy, wait.ID) {
				continue
			}
		}
		accepted, err := r.subscriptionAcceptedForWaitLocked(
			execution,
			*wait,
			*currentSignal,
		)
		if err != nil {
			return err
		}
		if !accepted {
			continue
		}

		response := jsonutil.MustCanonicalValue(workflowEventWaitOutput(*currentSignal))
		if !waitMatchesEvent(
			*wait,
			response,
			currentSignal.Source,
			currentSignal.Data,
			currentSignal.Correlation,
		) {
			continue
		}
		if err := validateWorkflowSchema(wait.Request.InputSchema, response); err != nil {
			return fmt.Errorf("validate event wait response: %w", err)
		}
		if err := r.resolveDurableWaitLocked(
			session,
			execution,
			wait,
			response,
			&ExternalReceipt{
				System:      "workflowsession-event",
				Reference:   signal.ID,
				ConfirmedAt: r.now(),
			},
			nil,
			true,
		); err != nil {
			return err
		}

		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return errors.New("event wait execution disappeared")
		}
		wait = mutableWait(execution, waitID)
		currentSignal = mutableExecutionSignal(
			execution,
			signal.Source,
			signal.ID,
		)
		if wait == nil || currentSignal == nil {
			return errors.New("event wait settlement lost its durable owner")
		}
		if wait.Request.Consume {
			if !containsWaitID(currentSignal.ConsumedBy, wait.ID) {
				currentSignal.ConsumedBy = append(
					currentSignal.ConsumedBy,
					wait.ID,
				)
			}
			if subscriptionBound &&
				!signalConsumedBySubscription(*currentSignal, consumption) {
				if !slices.Contains(
					currentSignal.ConsumedSubscriptions,
					consumption.Subscription,
				) {
					currentSignal.ConsumedSubscriptions = append(
						currentSignal.ConsumedSubscriptions,
						consumption.Subscription,
					)
				}
				currentSignal.SubscriptionConsumptions = append(
					currentSignal.SubscriptionConsumptions,
					consumption,
				)
			}
		}
	}
	return nil
}

func (r *Runtime) wakeChannelWaitsLocked(
	session *Session,
	execution *Execution,
	message ChannelMessage,
) error {
	if session == nil || execution == nil {
		return errors.New("channel wait owner is unavailable")
	}

	executionID := execution.ID
	waitIDs := make([]basesession.WaitID, 0, len(execution.Waits))
	for _, wait := range execution.Waits {
		waitIDs = append(waitIDs, wait.ID)
	}
	for _, waitID := range waitIDs {
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return errors.New("channel wait execution disappeared")
		}
		wait := mutableWait(execution, waitID)
		if wait == nil ||
			wait.Status != WaitStatusPending ||
			wait.Request.Kind != WaitKindChannel ||
			wait.Request.Channel != message.Channel ||
			message.Sequence <= wait.Request.Cursor {
			continue
		}
		currentMessage := mutableChannelMessage(
			execution,
			message.Channel,
			message.ID,
		)
		if currentMessage == nil {
			return errors.New("channel wait message disappeared")
		}
		if wait.Request.Consume &&
			containsWaitID(currentMessage.ConsumedBy, wait.ID) {
			continue
		}

		response := jsonutil.MustCanonicalValue(channelWaitOutput{
			ID:          message.ID,
			Sequence:    message.Sequence,
			Channel:     message.Channel,
			Kind:        message.Kind,
			Data:        currentMessage.Data.Clone(),
			Correlation: currentMessage.Correlation.Clone(),
			Time:        message.CreatedAt,
		})
		if !waitMatchesEvent(
			*wait,
			response,
			"",
			message.Data,
			message.Correlation,
		) {
			continue
		}
		if err := validateWorkflowSchema(wait.Request.InputSchema, response); err != nil {
			return fmt.Errorf("validate channel wait response: %w", err)
		}
		if err := r.resolveDurableWaitLocked(
			session,
			execution,
			wait,
			response,
			&ExternalReceipt{
				System:      "workflowsession-channel",
				Reference:   message.ID,
				ConfirmedAt: r.now(),
			},
			nil,
			true,
		); err != nil {
			return err
		}

		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return errors.New("channel wait execution disappeared")
		}
		wait = mutableWait(execution, waitID)
		currentMessage = mutableChannelMessage(execution, message.Channel, message.ID)
		if wait != nil && wait.Request.Consume && currentMessage != nil &&
			!containsWaitID(currentMessage.ConsumedBy, wait.ID) {
			currentMessage.ConsumedBy = append(
				currentMessage.ConsumedBy,
				wait.ID,
			)
		}
	}
	return nil
}

func (r *Runtime) resolveDurableWaitLocked(
	session *Session,
	execution *Execution,
	wait *Wait,
	value jsonutil.CanonicalValue,
	receipt *ExternalReceipt,
	errorValue *SanitizedError,
	confirmed bool,
) error {
	if session == nil || execution == nil || wait == nil {
		return errors.New("wait owner is unavailable")
	}
	item := mutableWorkItem(execution, wait.WorkItemID)
	if item == nil || item.State != WorkItemStateWaiting {
		return errors.New("wait owner WorkItem is unavailable")
	}

	wait.Status = WaitStatusResolved
	wait.Response = value.Clone()
	wait.Error = errorValue
	wait.UpdatedAt = r.now()
	item.WaitID = ""
	r.cancelWaitDeadlineLocked(wait.ID)
	delete(r.privateWaits, wait.ID)

	r.finishWorkLocked(
		session,
		execution,
		item,
		activeAttempt(execution, item.ID),
		WorkExecutionResult{
			Output: &WorkItemOutput{
				Value:   value.Clone(),
				Receipt: receipt,
			},
			Error:     errorValue,
			Confirmed: confirmed,
		},
	)
	return nil
}

func (r *Runtime) wakeCompletionWorkWaitsLocked(
	session *Session,
	execution *Execution,
	completed WorkItem,
) {
	executionID := execution.ID
	waitIDs := make([]basesession.WaitID, 0, len(execution.Waits))
	for _, wait := range execution.Waits {
		waitIDs = append(waitIDs, wait.ID)
	}
	for _, waitID := range waitIDs {
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return
		}
		wait := mutableWait(execution, waitID)
		if wait == nil {
			continue
		}
		if wait.Status != WaitStatusPending ||
			wait.Request.Kind != WaitKindChild ||
			wait.Request.Completion == nil ||
			wait.Request.Completion.WorkItemID != completed.ID {
			continue
		}

		value, errorValue, confirmed := completionWorkItemResult(completed)
		if err := validateWorkflowSchema(wait.Request.InputSchema, value); err != nil {
			continue
		}
		_ = r.resolveDurableWaitLocked(
			session,
			execution,
			wait,
			value,
			&ExternalReceipt{
				System:      workflowSessionCompletion,
				Reference:   string(completed.ID),
				ConfirmedAt: r.now(),
			},
			errorValue,
			confirmed,
		)
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return
		}
	}
}

func (r *Runtime) wakeCompletionFrameWaitsLocked(
	session *Session,
	execution *Execution,
	frame ProgramFrame,
) {
	if !frame.Status.Terminal() {
		return
	}
	executionID := execution.ID
	waitIDs := make([]basesession.WaitID, 0, len(execution.Waits))
	for _, wait := range execution.Waits {
		waitIDs = append(waitIDs, wait.ID)
	}
	for _, waitID := range waitIDs {
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return
		}
		wait := mutableWait(execution, waitID)
		if wait == nil {
			continue
		}
		if wait.Status != WaitStatusPending ||
			wait.Request.Kind != WaitKindChild ||
			wait.Request.Completion == nil ||
			wait.Request.Completion.FrameID != frame.ID {
			continue
		}

		item := mutableWorkItem(execution, wait.WorkItemID)
		if item != nil && item.Type == WorkItemTypeChildCall {
			value, errorValue, confirmed := childCallFrameResult(frame)
			var receipt *ExternalReceipt
			if confirmed {
				receipt = cloneReconciliationReceipt(frame.Receipt)
				if receipt == nil {
					receipt = &ExternalReceipt{
						System:      workflowSessionCompletion,
						Reference:   string(frame.ID),
						ConfirmedAt: r.now(),
					}
				}
			}
			_ = r.resolveDurableWaitLocked(
				session,
				execution,
				wait,
				value,
				receipt,
				errorValue,
				confirmed,
			)
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return
			}
			continue
		}

		value := jsonutil.MustCanonicalValue(completionWaitOutput{
			FrameID: frame.ID,
			Output:  frame.Output.Clone(),
		})
		var errorValue *SanitizedError
		confirmed := frame.Status == ProgramFrameStateCompleted
		if frame.Status == ProgramFrameStateFailed && frame.Error != nil {
			copyValue := *frame.Error
			copyValue.Details = frame.Error.Details.Clone()
			copyValue.Causes = append([]SanitizedError(nil), frame.Error.Causes...)
			errorValue = &copyValue
		}
		if frame.Status == ProgramFrameStateCancelled {
			errorValue = &SanitizedError{
				Code:     completionCancelled,
				Category: ErrorCategoryCancellation,
				Message:  "completed frame was cancelled",
			}
		}
		if err := validateWorkflowSchema(wait.Request.InputSchema, value); err != nil {
			continue
		}
		_ = r.resolveDurableWaitLocked(
			session,
			execution,
			wait,
			value,
			&ExternalReceipt{
				System:      workflowSessionCompletion,
				Reference:   string(frame.ID),
				ConfirmedAt: r.now(),
			},
			errorValue,
			confirmed,
		)
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return
		}
	}
}

func childCallFrameResult(
	frame ProgramFrame,
) (jsonutil.CanonicalValue, *SanitizedError, bool) {
	value := frame.Output.Clone()
	if len(value) == 0 {
		value = jsonutil.MustCanonicalValue(nil)
	}

	switch frame.Status {
	case ProgramFrameStateCompleted:
		return value, nil, true

	case ProgramFrameStateFailed:
		if frame.Error == nil {
			return value, &SanitizedError{
				Code:     "child_call_failed",
				Category: ErrorCategoryExecution,
				Message:  "child call frame failed without an error",
			}, false
		}
		errorValue := cloneWorkflowSanitizedError(frame.Error)
		return value, errorValue,
			errorValue.Effect == EffectStateConfirmedNotApplied

	case ProgramFrameStateCancelled:
		return value, &SanitizedError{
			Code:     completionCancelled,
			Category: ErrorCategoryCancellation,
			Message:  "child call frame was cancelled",
		}, false

	default:
		return value, &SanitizedError{
			Code:     "child_call_not_terminal",
			Category: ErrorCategoryExecution,
			Message:  "child call frame did not reach a terminal state",
		}, false
	}
}

func completionWorkItemResult(
	item WorkItem,
) (jsonutil.CanonicalValue, *SanitizedError, bool) {
	output := jsonutil.CanonicalValue(nil)
	if item.Output != nil {
		output = item.Output.Value.Clone()
		if len(output) == 0 && item.Output.Tool != nil {
			output = item.Output.Tool.Structured.Clone()
		}
	}
	if len(output) == 0 {
		output = jsonutil.MustCanonicalValue(completionWaitOutput{
			WorkItemID: item.ID,
		})
	}

	// Tool domains can return a confirmed typed error or skipped result as a
	// completed WorkItem. Completion waits must preserve that terminal meaning
	// instead of converting it into synthetic child success.
	if item.State == WorkItemStateCompleted &&
		item.Output != nil &&
		item.Output.Tool != nil &&
		item.Output.Tool.Kind != basesession.ToolResultKindSuccess {
		code := "completion_tool_failed"
		message := item.Output.Tool.Error
		if item.Output.Tool.Kind == basesession.ToolResultKindSkipped {
			code = "completion_tool_skipped"
		}
		if message == "" {
			message = item.Output.Tool.Text
		}
		if message == "" {
			message = "completed Tool WorkItem did not succeed"
		}
		return output, &SanitizedError{
			Code:     code,
			Category: ErrorCategoryExecution,
			Effect:   item.EffectState,
			Message:  message,
		}, true
	}

	switch item.State {
	case WorkItemStateCompleted:
		return output, nil, true
	case WorkItemStateCancelled:
		return output, &SanitizedError{
			Code:     completionCancelled,
			Category: ErrorCategoryCancellation,
			Message:  "completed WorkItem was cancelled",
		}, true
	case WorkItemStateUncertain:
		return output, &SanitizedError{
			Code:     "completion_uncertain",
			Category: ErrorCategoryUncertainty,
			Effect:   item.EffectState,
			Message:  "completed WorkItem outcome is uncertain",
		}, false
	default:
		if item.Error != nil {
			copyValue := *item.Error
			copyValue.Details = item.Error.Details.Clone()
			copyValue.Causes = append([]SanitizedError(nil), item.Error.Causes...)
			return output, &copyValue, true
		}
		return output, &SanitizedError{
			Code:     "completion_failed",
			Category: ErrorCategoryExecution,
			Effect:   item.EffectState,
			Message:  "completed WorkItem did not succeed",
		}, true
	}
}

func (s ConversationPublicationState) Terminal() bool {
	switch s {
	case ConversationPublicationStateDelivered,
		ConversationPublicationStateFailed:
		return true
	default:
		return false
	}
}

func (p ConversationPublication) Validate() error {
	if err := basesession.ValidateID(
		"conversation publication command id",
		string(p.CommandID),
	); err != nil {
		return err
	}
	if err := basesession.ValidateID(
		"conversation publication base command id",
		string(p.BaseCommandID),
	); err != nil {
		return err
	}
	if p.ExecutionID != "" {
		if err := validateID(
			"conversation publication execution id",
			string(p.ExecutionID),
		); err != nil {
			return err
		}
	}
	if p.CreatedAt.IsZero() || p.UpdatedAt.IsZero() {
		return errors.New("conversation publication timestamps are required")
	}
	for _, message := range p.Messages {
		if err := basesession.ValidateConversationMessage(message); err != nil {
			return err
		}
	}
	switch p.State {
	case ConversationPublicationStatePending:
		if p.Error != nil {
			return errors.New("pending conversation publication has an error")
		}
	case ConversationPublicationStateDelivered:
		if p.Error != nil {
			return errors.New("delivered conversation publication has an error")
		}
	case ConversationPublicationStateFailed:
		if p.Error == nil {
			return errors.New("failed conversation publication has no error")
		}
		if err := validateReconciliationError(p.Error); err != nil {
			return err
		}
	default:
		return errors.New("conversation publication state is invalid")
	}
	return nil
}

func mutableConversationPublication(
	session *Session,
	commandID basesession.CommandID,
) *ConversationPublication {
	if session == nil {
		return nil
	}
	for index := range session.Publications {
		if session.Publications[index].CommandID == commandID {
			return &session.Publications[index]
		}
	}
	return nil
}

// PublishExecutionResult derives semantic publication content from one
// terminal Workflow Execution. Browser callers supply only the eligible
// Execution reference and the expected conversation boundary.
func (r *Runtime) PublishExecutionResult(
	ctx context.Context,
	command PublishExecutionResultCommand,
) (*CommandReceipt, error) {
	receipt, err := r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			if message := workflowSessionAdmissionMessage(session); message != "" {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   message,
				}, nil
			}

			execution := mutableSessionExecution(
				session,
				command.ExecutionID,
			)
			if execution == nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "execution result is unavailable",
				}, nil
			}
			if command.Meta.ExpectedExecutionRevision != nil &&
				execution.Revision != *command.Meta.ExpectedExecutionRevision {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "execution revision mismatch",
				}, nil
			}
			if !execution.State.Terminal() {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "execution result is not terminal",
				}, nil
			}
			if execution.SupersededByExecutionID != "" {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "execution result was superseded by a conversation edit",
				}, nil
			}

			value, valueErr := executionResultPublicationValue(*execution)
			if valueErr != nil {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     valueErr.Error(),
				}, nil
			}
			text := string(value)
			if decoded, decodeErr := jsonutil.DecodeCanonicalValue[string](value); decodeErr == nil &&
				strings.TrimSpace(decoded) != "" {
				text = decoded
			}

			now := r.now()
			session.Publications = append(
				session.Publications,
				ConversationPublication{
					CommandID: command.Meta.ID,
					BaseCommandID: basesession.CommandID(
						"workflow-result-publication:" +
							string(command.Meta.ID),
					),
					ExecutionID: command.ExecutionID,
					Boundary:    command.Boundary,
					Source: basesession.MessageProvenance{
						Owner: basesession.TurnOwner{
							Category: basesession.TurnOwnerCategoryExternal,
							ID:       "workflow-execution:" + string(command.ExecutionID),
						},
					},
					Messages: []basesession.ConversationMessage{{
						Role:   basesession.MessageRoleAssistant,
						Status: string(basesession.MessageStatusCompleted),
						Text:   text,
					}},
					State:     ConversationPublicationStatePending,
					CreatedAt: now,
					UpdatedAt: now,
				},
			)
			r.touchSessionLocked(session)
			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				Pending:         true,
				SessionID:       session.ID,
				ExecutionID:     command.ExecutionID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted {
		return receipt, err
	}
	r.scheduleConversationPublication(ctx, command.SessionID, command.Meta.ID)
	return receipt, nil
}

func executionResultPublicationValue(
	execution Execution,
) (jsonutil.CanonicalValue, error) {
	for _, frame := range execution.ProgramFrames {
		if frame.ParentFrameID != "" || !frame.Status.Terminal() {
			continue
		}
		if len(frame.Output) == 0 || !frame.Output.Valid() {
			return nil, errors.New(
				"execution has no publishable declared result",
			)
		}
		return frame.Output.Clone(), nil
	}
	return nil, errors.New("execution has no terminal root result")
}

// PublishConversation persists an idempotent Workflow-to-Base publication
// obligation. The Base command is delivered only after this Workflow state is
// durable and is retried with the same Base command identity after recovery.
func (r *Runtime) PublishConversation(
	ctx context.Context,
	command PublishConversationCommand,
) (*CommandReceipt, error) {
	receipt, err := r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			if message := workflowSessionAdmissionMessage(session); message != "" {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   message,
				}, nil
			}
			if mutableConversationPublication(session, command.Meta.ID) != nil {
				return nil, errors.New(
					"conversation publication command already exists",
				)
			}
			now := r.now()
			session.Publications = append(session.Publications, ConversationPublication{
				CommandID: command.Meta.ID,
				BaseCommandID: basesession.CommandID(
					"workflow-publication:" + string(command.Meta.ID),
				),
				ExecutionID: command.ExecutionID,
				Boundary:    command.Boundary,
				Source:      command.Source,
				Messages:    command.Messages,
				State:       ConversationPublicationStatePending,
				CreatedAt:   now,
				UpdatedAt:   now,
			})
			r.touchSessionLocked(session)
			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				Pending:         true,
				SessionID:       session.ID,
				ExecutionID:     command.ExecutionID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted {
		return receipt, err
	}
	r.scheduleConversationPublication(ctx, command.SessionID, command.Meta.ID)
	return receipt, nil
}

func (r *Runtime) resumePendingPublications(ctx context.Context) {
	r.mu.RLock()
	pending := make([]struct {
		sessionID basesession.SessionID
		commandID basesession.CommandID
	}, 0)
	for sessionID, session := range r.sessions {
		if session.Closing != nil {
			continue
		}
		for _, publication := range session.Publications {
			if publication.State != ConversationPublicationStatePending {
				continue
			}
			pending = append(pending, struct {
				sessionID basesession.SessionID
				commandID basesession.CommandID
			}{sessionID, publication.CommandID})
		}
	}
	r.mu.RUnlock()

	for _, publication := range pending {
		r.scheduleConversationPublication(
			context.WithoutCancel(ctx),
			publication.sessionID,
			publication.commandID,
		)
	}
}

func (r *Runtime) scheduleConversationPublication(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) {
	if r == nil || commandID == "" {
		return
	}
	r.launchAsync("WorkflowSession conversation publication", func() {
		timer := time.NewTimer(baseTurnRetryDelay)
		defer timer.Stop()
		select {
		case <-r.lifecycleCtx.Done():
			return
		case <-timer.C:
		}
		r.dispatchConversationPublication(
			context.WithoutCancel(ctx),
			sessionID,
			commandID,
		)
	}, nil)
}

func (r *Runtime) dispatchConversationPublication(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) {
	r.mu.RLock()
	session := r.sessions[sessionID]
	publication := mutableConversationPublication(session, commandID)
	service := r.baseTurns
	if r.closed || session == nil || session.Closing != nil ||
		publication == nil ||
		publication.State != ConversationPublicationStatePending {
		r.mu.RUnlock()
		return
	}
	snapshot := jsonutil.CloneJSONInValue(*publication)
	r.mu.RUnlock()

	if service == nil {
		r.scheduleConversationPublication(ctx, sessionID, commandID)
		return
	}

	receipt, err := service.PublishConversation(
		ctx,
		basesession.PublishConversationCommand{
			Meta:      basesession.CommandMeta{ID: snapshot.BaseCommandID},
			SessionID: sessionID,
			Boundary:  snapshot.Boundary,
			Source:    snapshot.Source,
			Messages:  snapshot.Messages,
		},
	)
	if err != nil {
		r.scheduleConversationPublication(ctx, sessionID, commandID)
		return
	}
	if receipt == nil || !receipt.Accepted {
		message := "Base conversation publication was rejected"
		if receipt != nil && receipt.Message != "" {
			message = receipt.Message
		}
		r.settleConversationPublication(
			ctx,
			sessionID,
			commandID,
			nil,
			&SanitizedError{
				Code:     "conversation_publication_rejected",
				Category: ErrorCategoryExecution,
				Message:  message,
			},
		)
		return
	}
	r.settleConversationPublication(
		ctx,
		sessionID,
		commandID,
		receipt,
		nil,
	)
}

func (r *Runtime) settleConversationPublication(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
	baseReceipt *basesession.CommandReceipt,
	failure *SanitizedError,
) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	session := r.sessions[sessionID]
	publication := mutableConversationPublication(session, commandID)
	if session == nil || publication == nil ||
		publication.State != ConversationPublicationStatePending {
		r.mu.Unlock()
		return
	}

	previous := jsonutil.CloneJSONInValue(*session)
	now := r.now()
	if failure == nil {
		publication.State = ConversationPublicationStateDelivered
		publication.MessageIDs = baseReceipt.MessageIDs
		publication.Error = nil
	} else {
		publication.State = ConversationPublicationStateFailed
		publication.Error = failure
	}
	publication.UpdatedAt = now
	r.touchSessionLocked(session)
	updatePublicationReceiptLocked(
		session,
		commandID,
		publication,
	)
	if err := r.persistLocked(
		ctx,
		checkpointReasonSubmissionStarted,
		session,
	); err != nil {
		*session = previous
		r.mu.Unlock()
		r.scheduleConversationPublication(ctx, sessionID, commandID)
		return
	}
	r.publishLocked(ctx, session, publication.ExecutionID, RuntimeEventSessionChanged)
	r.mu.Unlock()
}

func updatePublicationReceiptLocked(
	session *Session,
	commandID basesession.CommandID,
	publication *ConversationPublication,
) {
	if session == nil || publication == nil {
		return
	}
	for index := range session.WorkflowCommands {
		record := &session.WorkflowCommands[index]
		if record.ID != commandID {
			continue
		}
		record.Receipt.Pending = false
		record.Receipt.MessageIDs = publication.MessageIDs
		record.Receipt.Message = ""
		if publication.Error != nil {
			record.Receipt.Message = publication.Error.Message
		}
		record.Receipt.SessionRevision = workflowSessionRevision(session)
		return
	}
}
