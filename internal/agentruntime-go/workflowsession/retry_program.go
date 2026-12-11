package workflowsession

import (
	"errors"
	"slices"
	"strconv"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	retryBoundaryInterpreterVersion = uint32(1)
	retryBoundaryWorkPrefix         = "retry-backoff"
	retryBoundaryFramePrefix        = "retry-frame"
)

type retryProgramPayload struct {
	Child ProgramSnapshot `json:"child"`
	Retry RetryPolicy     `json:"retry"`
}

type retryProgramAttempt struct {
	ID         AttemptID       `json:"id"`
	Number     int             `json:"number"`
	FrameID    ProgramFrameID  `json:"frameID"`
	StartedAt  time.Time       `json:"startedAt"`
	FinishedAt *time.Time      `json:"finishedAt,omitempty"`
	Error      *SanitizedError `json:"error,omitempty"`
}

type retryProgramState struct {
	Attempt                   int                      `json:"attempt"`
	ChildFrameID              ProgramFrameID           `json:"childFrameID,omitempty"`
	RetryWorkItemID           WorkItemID               `json:"retryWorkItemID,omitempty"`
	RetryAt                   *time.Time               `json:"retryAt,omitempty"`
	LastError                 *SanitizedError          `json:"lastError,omitempty"`
	Attempts                  []retryProgramAttempt    `json:"attempts,omitempty"`
	TargetSets                []WorkflowTargetSetState `json:"targetSets,omitempty"`
	CapturedChild             *ProgramSnapshot         `json:"capturedChild,omitempty"`
	BaseTurnRetrySourceTurnID basesession.TurnID       `json:"baseTurnRetrySourceTurnID,omitempty"`
	CausalEffectWorkItemIDs   []WorkItemID             `json:"causalEffectWorkItemIDs,omitempty"`
}

func NewRetryBoundaryProgram(
	child ProgramSnapshot,
	retry RetryPolicy,
) (ProgramSnapshot, error) {
	if child.InterpreterID == "" ||
		child.InterpreterVersion == 0 ||
		!child.Payload.Valid() {
		return ProgramSnapshot{}, errors.New("retry boundary child program is invalid")
	}
	if err := retry.Validate(); err != nil {
		return ProgramSnapshot{}, err
	}
	return programSnapshot(
		BuiltinRetryBoundaryInterpreterID,
		retryProgramPayload{
			Child: child,
			Retry: retry,
		},
	)
}

type retryBoundaryInterpreter struct{}

func (retryBoundaryInterpreter) ID() string {
	return BuiltinRetryBoundaryInterpreterID
}

func (retryBoundaryInterpreter) Version() uint32 {
	return retryBoundaryInterpreterVersion
}

func (retryBoundaryInterpreter) ValidateSnapshot(
	snapshot ProgramSnapshot,
) error {
	if snapshot.InterpreterID != BuiltinRetryBoundaryInterpreterID ||
		snapshot.InterpreterVersion != retryBoundaryInterpreterVersion {
		return errors.New("unsupported retry boundary program version")
	}

	var payload retryProgramPayload
	if err := jsonutil.DecodeCanonicalInto(snapshot.Payload, &payload); err != nil {
		return err
	}
	if payload.Child.InterpreterID == "" ||
		payload.Child.InterpreterVersion == 0 ||
		!payload.Child.Payload.Valid() {
		return errors.New("retry boundary child program is invalid")
	}
	return payload.Retry.Validate()
}

func (retryBoundaryInterpreter) ValidateState(state ProgramState) error {
	if state.Type != BuiltinRetryBoundaryInterpreterID ||
		state.Version != retryBoundaryInterpreterVersion {
		return errors.New("unsupported retry boundary state version")
	}

	var value retryProgramState
	if err := jsonutil.DecodeCanonicalInto(state.Data, &value); err != nil {
		return err
	}
	return value.Validate()
}

func (retryBoundaryInterpreter) InitialState(
	_ ProgramSnapshot,
	_ time.Time,
) (ProgramState, error) {
	return encodeRetryProgramState(retryProgramState{}), nil
}

func (i retryBoundaryInterpreter) Advance(
	frame ProgramFrame,
	execution Execution,
	event ProgramEvent,
) (ProgramTransition, error) {
	var payload retryProgramPayload
	if err := jsonutil.DecodeCanonicalInto(frame.Program.Payload, &payload); err != nil {
		return ProgramTransition{}, err
	}
	var state retryProgramState
	if err := jsonutil.DecodeCanonicalInto(frame.State.Data, &state); err != nil {
		return ProgramTransition{}, err
	}

	now := retryProgramEventTime(frame, event)

	switch event.Kind {
	case ProgramEventStarted:
		if state.ChildFrameID == "" && state.RetryWorkItemID == "" {
			return i.startChild(frame, payload, state, now)
		}

	case ProgramEventChildSettled:
		if event.ChildFrameID != state.ChildFrameID {
			return ProgramTransition{
				State: encodeRetryProgramState(state),
			}, nil
		}
		return i.settleChild(frame, execution, payload, state, now)

	case ProgramEventWorkSettled:
		if event.WorkItemID != state.RetryWorkItemID {
			return ProgramTransition{
				State: encodeRetryProgramState(state),
			}, nil
		}
		return i.settleBackoff(frame, execution, payload, state, now)

	case ProgramEventContinue:
		if state.ChildFrameID != "" {
			child := mutableFrame(&execution, state.ChildFrameID)
			if child != nil && child.Status.Terminal() {
				return i.settleChild(frame, execution, payload, state, now)
			}
		}
		if state.RetryWorkItemID != "" {
			item := executionWorkItem(execution, state.RetryWorkItemID)
			if item != nil && item.State.Terminal() {
				return i.settleBackoff(
					frame,
					execution,
					payload,
					state,
					now,
				)
			}
		}

	case ProgramEventCancelled:
		status := ProgramFrameStateCancelled
		return ProgramTransition{
			State:  encodeRetryProgramState(state),
			Status: &status,
			Error: &SanitizedError{
				Code:     "workflow_retry_cancelled",
				Category: ErrorCategoryCancellation,
				Message:  "workflow retry boundary was cancelled",
			},
		}, nil
	default:
	}

	return ProgramTransition{
		State: encodeRetryProgramState(state),
	}, nil
}

func (i retryBoundaryInterpreter) startChild(
	frame ProgramFrame,
	payload retryProgramPayload,
	state retryProgramState,
	now time.Time,
) (ProgramTransition, error) {
	if state.Attempt == 0 {
		state.Attempt = 1
	}

	childID := ProgramFrameID(
		retryBoundaryFramePrefix + ":" +
			string(frame.ID) + ":" +
			strconv.Itoa(state.Attempt),
	)
	childSnapshot := payload.Child
	if state.CapturedChild != nil {
		childSnapshot = *state.CapturedChild
	}
	if state.BaseTurnRetrySourceTurnID != "" {
		var sourceErr error
		childSnapshot, _, sourceErr = retryProgramWithBaseTurnRetrySource(
			childSnapshot,
			state.BaseTurnRetrySourceTurnID,
		)
		if sourceErr != nil {
			return ProgramTransition{}, sourceErr
		}
	}

	child, err := retryProgramChildSnapshot(
		childSnapshot,
		state.TargetSets,
	)
	if err != nil {
		return ProgramTransition{}, err
	}

	deadline := cloneTime(frame.Deadline)
	if payload.Retry.PerAttemptTimeout != "" {
		timeout, err := payload.Retry.PerAttemptTimeout.Deadline(now)
		if err != nil {
			return ProgramTransition{}, err
		}
		deadline = earlierDeadline(deadline, &timeout)
	}

	state.ChildFrameID = childID
	state.RetryWorkItemID = ""
	state.RetryAt = nil
	state.Attempts = append(state.Attempts, retryProgramAttempt{
		ID: AttemptID(
			retryBoundaryFramePrefix + ":" +
				string(frame.ID) + ":" +
				strconv.Itoa(state.Attempt),
		),
		Number:    state.Attempt,
		FrameID:   childID,
		StartedAt: now,
	})

	status := ProgramFrameStateRunning
	return ProgramTransition{
		State:  encodeRetryProgramState(state),
		Status: &status,
		Frames: []ProgramFrameIntent{{
			ID:            childID,
			Path:          "attempt/" + strconv.Itoa(state.Attempt),
			Program:       child,
			Deadline:      deadline,
			BudgetScopeID: frame.BudgetScopeID,
			Cleanup:       workflowProgramRunsCleanup(child),
		}},
	}, nil
}

func (i retryBoundaryInterpreter) settleChild(
	frame ProgramFrame,
	execution Execution,
	payload retryProgramPayload,
	state retryProgramState,
	now time.Time,
) (ProgramTransition, error) {
	child := mutableFrame(&execution, state.ChildFrameID)
	if child == nil || child.ParentFrameID != frame.ID {
		return ProgramTransition{}, errors.New(
			"retry boundary child program frame is unavailable",
		)
	}
	if !child.Status.Terminal() {
		return ProgramTransition{
			State: encodeRetryProgramState(state),
		}, nil
	}

	failure := retryBoundaryFrameFailure(*child)
	sourceTurnID := retryChildBaseTurnID(execution, *child)
	if sourceTurnID == "" {
		sourceTurnID = state.BaseTurnRetrySourceTurnID
	}
	retryCaptureTargetSets(*child, &state)
	state.CausalEffectWorkItemIDs = mergeWorkflowCausalEffectWorkItemIDs(
		state.CausalEffectWorkItemIDs,
		workflowFrameCausalEffectWorkItemIDs(*child),
	)
	retryFinishAttempt(&state, child.ID, now, failure)
	state.ChildFrameID = ""

	if child.Status == ProgramFrameStateCompleted {
		state.BaseTurnRetrySourceTurnID = ""
		status := ProgramFrameStateCompleted
		return ProgramTransition{
			State:  encodeRetryProgramState(state),
			Status: &status,
			Output: child.Output.Clone(),
		}, nil
	}

	if retryBoundaryCanRetry(
		execution,
		payload.Retry,
		state,
		*child,
		failure,
	) {
		if sourceTurnID != "" {
			state.BaseTurnRetrySourceTurnID = sourceTurnID
			state.CapturedChild = nil
		} else if state.CapturedChild == nil {
			captured, captureErr := retryCaptureChildCall(
				execution,
				*child,
				payload.Child,
			)
			if captureErr != nil {
				return ProgramTransition{}, captureErr
			}
			state.CapturedChild = &captured
		}
		return i.scheduleBackoff(frame, payload, state, now)
	}

	state.BaseTurnRetrySourceTurnID = ""
	status := ProgramFrameStateFailed
	if child.Status == ProgramFrameStateCancelled {
		status = ProgramFrameStateCancelled
	}
	return ProgramTransition{
		State:  encodeRetryProgramState(state),
		Status: &status,
		Error:  failure,
	}, nil
}

func (i retryBoundaryInterpreter) scheduleBackoff(
	frame ProgramFrame,
	payload retryProgramPayload,
	state retryProgramState,
	now time.Time,
) (ProgramTransition, error) {
	next, err := retryAt(
		payload.Retry,
		WorkItemID(frame.ID),
		state.Attempt,
		now,
	)
	if err != nil {
		return ProgramTransition{}, err
	}

	workID := WorkItemID(
		retryBoundaryWorkPrefix + ":" +
			string(frame.ID) + ":" +
			strconv.Itoa(state.Attempt+1),
	)
	state.RetryWorkItemID = workID
	state.RetryAt = &next

	status := ProgramFrameStateWaiting
	return ProgramTransition{
		State:  encodeRetryProgramState(state),
		Status: &status,
		WorkItems: []WorkItemIntent{{
			ID:            workID,
			ProgramPath:   "retry/backoff/" + strconv.Itoa(state.Attempt+1),
			Type:          WorkItemTypeWait,
			Automatic:     true,
			BudgetScopeID: frame.BudgetScopeID,
			Effect:        EffectContract{Kind: EffectKindRead},
			Input: WorkItemPayload{
				Wait: &WaitWork{
					Request: WaitRequest{
						Kind:     WaitKindTimer,
						Deadline: cloneTime(frame.Deadline),
						Timer: &TimerWait{
							ScheduledAt: now,
							FireAt:      next,
						},
					},
				},
			},
		}},
	}, nil
}

func (i retryBoundaryInterpreter) settleBackoff(
	frame ProgramFrame,
	execution Execution,
	payload retryProgramPayload,
	state retryProgramState,
	now time.Time,
) (ProgramTransition, error) {
	item := executionWorkItem(execution, state.RetryWorkItemID)
	if item == nil || item.FrameID != frame.ID {
		return ProgramTransition{}, errors.New(
			"retry boundary backoff work item is unavailable",
		)
	}
	if !item.State.Terminal() {
		return ProgramTransition{
			State: encodeRetryProgramState(state),
		}, nil
	}
	if item.State != WorkItemStateCompleted {
		status := ProgramFrameStateFailed
		return ProgramTransition{
			State:  encodeRetryProgramState(state),
			Status: &status,
			Error:  retryBoundaryWorkFailure(*item),
		}, nil
	}

	state.RetryWorkItemID = ""
	state.RetryAt = nil
	state.Attempt++
	return i.startChild(frame, payload, state, now)
}

func retryChildBaseTurnID(
	execution Execution,
	child ProgramFrame,
) basesession.TurnID {
	var source basesession.TurnID
	for _, item := range execution.WorkItems {
		if item.FrameID != child.ID ||
			item.Type != WorkItemTypeBaseTurn ||
			item.Input.BaseTurn == nil ||
			item.Input.BaseTurn.Reference == nil ||
			!item.Input.BaseTurn.Reference.Admitted {
			continue
		}

		reference := item.Input.BaseTurn.Reference
		if reference.TurnID == "" {
			continue
		}
		if source != "" && source != reference.TurnID {
			return ""
		}
		source = reference.TurnID
	}
	return source
}

// transferRetryBaseTurnSourceLocked removes copied Model or Agent invocation
// facts from a retry child as soon as BaseSession has admitted its Turn. The
// retry boundary keeps only the Base Turn ID until it creates the next graph
// attempt.
func (r *Runtime) transferRetryBaseTurnSourceLocked(
	execution *Execution,
	item *WorkItem,
	sourceTurnID basesession.TurnID,
) (bool, error) {
	if execution == nil || item == nil || sourceTurnID == "" {
		return false, nil
	}

	child := mutableFrame(execution, item.FrameID)
	if child == nil || child.ParentFrameID == "" {
		return false, nil
	}
	parent := mutableFrame(execution, child.ParentFrameID)
	if parent == nil ||
		parent.Program.InterpreterID != BuiltinRetryBoundaryInterpreterID ||
		parent.Program.InterpreterVersion != retryBoundaryInterpreterVersion {
		return false, nil
	}

	state, err := jsonutil.DecodeCanonicalValue[retryProgramState](
		parent.State.Data,
	)
	if err != nil {
		return false, errors.New("decode retry boundary state")
	}
	if state.ChildFrameID != child.ID {
		return false, nil
	}

	payload, err := jsonutil.DecodeCanonicalValue[retryProgramPayload](
		parent.Program.Payload,
	)
	if err != nil {
		return false, errors.New("decode retry boundary program")
	}

	childProgram, childChanged, err := discardRetryBaseTurnInvocation(
		child.Program,
	)
	if err != nil {
		return false, err
	}
	retryProgram, retryChanged, err := discardRetryBaseTurnInvocation(
		payload.Child,
	)
	if err != nil {
		return false, err
	}

	changed := false
	now := r.now()
	if childChanged {
		child.Program = childProgram
		child.UpdatedAt = now
		changed = true
	}
	if retryChanged {
		payload.Child = retryProgram
		encoded, encodeErr := canonicalWorkflowValue(payload)
		if encodeErr != nil {
			return false, encodeErr
		}
		parent.Program.Payload = encoded
		changed = true
	}
	if state.BaseTurnRetrySourceTurnID != sourceTurnID ||
		state.CapturedChild != nil {
		state.BaseTurnRetrySourceTurnID = sourceTurnID
		state.CapturedChild = nil
		parent.State = encodeRetryProgramState(state)
		changed = true
	}
	if changed {
		parent.UpdatedAt = now
	}
	return changed, nil
}

func retryProgramWithBaseTurnRetrySource(
	snapshot ProgramSnapshot,
	sourceTurnID basesession.TurnID,
) (ProgramSnapshot, bool, error) {
	return rewriteRetryBaseTurnInvocation(
		snapshot,
		sourceTurnID,
		true,
		true,
	)
}

func discardRetryBaseTurnInvocation(
	snapshot ProgramSnapshot,
) (ProgramSnapshot, bool, error) {
	return rewriteRetryBaseTurnInvocation(
		snapshot,
		"",
		false,
		false,
	)
}

func rewriteRetryBaseTurnInvocation(
	snapshot ProgramSnapshot,
	sourceTurnID basesession.TurnID,
	retainSource bool,
	requireCandidate bool,
) (ProgramSnapshot, bool, error) {
	if retainSource && sourceTurnID == "" {
		return ProgramSnapshot{}, false, errors.New(
			"retry Base Turn source is unavailable",
		)
	}

	program, err := WorkflowProgramFromSnapshot(snapshot)
	if err != nil {
		return ProgramSnapshot{}, false, err
	}

	matches := 0
	changed := false
	err = WalkWorkflowBlock(&program.Root, WorkflowTreeVisitor{
		OnStep: func(node WorkflowStepNode) error {
			if node.Step.Call == nil ||
				!retryBaseTurnCall(program, *node.Step.Call) {
				return nil
			}

			matches++
			if matches > 1 {
				return errors.New(
					"retry boundary child has more than one Base Turn call",
				)
			}

			nextSource := basesession.TurnID("")
			if retainSource {
				nextSource = sourceTurnID
			}
			call := node.Step.Call
			if call.LLMTemplate == nil &&
				call.CapturedLLMInvocation == nil &&
				len(call.PortInputs) == 0 &&
				call.RetrySourceTurnID == nextSource {
				return nil
			}

			call.LLMTemplate = nil
			call.CapturedLLMInvocation = nil
			call.PortInputs = nil
			call.RetrySourceTurnID = nextSource
			changed = true
			return nil
		},
	})
	if err != nil {
		return ProgramSnapshot{}, false, err
	}
	if requireCandidate && matches == 0 {
		return ProgramSnapshot{}, false, errors.New(
			"retry boundary child has no Base Turn call",
		)
	}
	if !changed {
		return snapshot, false, nil
	}

	payload, err := canonicalWorkflowValue(program)
	if err != nil {
		return ProgramSnapshot{}, false, err
	}
	snapshot.Payload = payload
	return snapshot, true, nil
}

func retryBaseTurnCall(
	program WorkflowProgram,
	call WorkflowCall,
) bool {
	if call.LLMTemplate != nil ||
		call.CapturedLLMInvocation != nil ||
		call.RetrySourceTurnID != "" {
		return true
	}
	if call.Target.Kind != WorkflowValueLiteral {
		return false
	}

	targetName, err := jsonutil.DecodeCanonicalValue[string](
		call.Target.Literal,
	)
	if err != nil {
		return false
	}
	target, found := program.Targets[targetName]
	if !found {
		return false
	}
	switch target.Kind {
	case WorkflowTargetModel,
		WorkflowTargetAgent,
		WorkflowTargetProviderTool:
		return true
	default:
		return false
	}
}

func retryBoundaryCanRetry(
	execution Execution,
	policy RetryPolicy,
	state retryProgramState,
	child ProgramFrame,
	failure *SanitizedError,
) bool {
	if failure == nil ||
		state.Attempt >= policy.MaxAttempts ||
		execution.Controls.CancellationRequested ||
		!retryMatches(policy.Match, *failure) {
		return false
	}
	return retryBoundarySettled(execution, child.ID)
}

func retryBoundarySettled(
	execution Execution,
	root ProgramFrameID,
) bool {
	for _, item := range execution.WorkItems {
		if item.FrameID != root &&
			!isDescendantFrame(execution, root, item.FrameID) {
			continue
		}
		if !item.State.Terminal() || item.ConsumedByWorkItemID != "" {
			return false
		}
		for _, wait := range execution.Waits {
			if wait.WorkItemID == item.ID &&
				(wait.Status == WaitStatusPending ||
					wait.Status == WaitStatusResolving) {
				return false
			}
		}
	}
	for _, frame := range execution.ProgramFrames {
		if frame.ID != root &&
			!isDescendantFrame(execution, root, frame.ID) {
			continue
		}
		if !frame.Status.Terminal() {
			return false
		}
	}
	return true
}

func retryBoundaryFrameFailure(
	frame ProgramFrame,
) *SanitizedError {
	if frame.Error != nil {
		return cloneWorkflowSanitizedError(frame.Error)
	}
	if frame.Status == ProgramFrameStateCancelled {
		return &SanitizedError{
			Code:     workflowChildCancelled,
			Category: ErrorCategoryCancellation,
			Message:  "retry boundary child program frame was cancelled",
		}
	}
	return &SanitizedError{
		Code:     "workflow_retry_child_failed",
		Category: ErrorCategoryExecution,
		Message:  "retry boundary child program frame failed",
	}
}

func retryBoundaryWorkFailure(
	item WorkItem,
) *SanitizedError {
	if item.Error != nil {
		return cloneWorkflowSanitizedError(item.Error)
	}
	return &SanitizedError{
		Code:     "workflow_retry_backoff_failed",
		Category: ErrorCategoryExecution,
		Message:  "workflow retry backoff did not complete",
	}
}

func retryFinishAttempt(
	state *retryProgramState,
	frameID ProgramFrameID,
	now time.Time,
	failure *SanitizedError,
) {
	if state == nil {
		return
	}
	for index := len(state.Attempts) - 1; index >= 0; index-- {
		attempt := &state.Attempts[index]
		if attempt.FrameID != frameID || attempt.FinishedAt != nil {
			continue
		}
		attempt.FinishedAt = &now
		attempt.Error = cloneWorkflowSanitizedError(failure)
		break
	}
	state.LastError = cloneWorkflowSanitizedError(failure)
}

func retryCaptureTargetSets(
	frame ProgramFrame,
	state *retryProgramState,
) {
	if state == nil || frame.Program.InterpreterID != WorkflowInterpreterID {
		return
	}
	_, workflowState, err := decodeWorkflowProgram(frame)
	if err != nil {
		return
	}
	state.TargetSets = workflowState.TargetSets
}

func retryProgramChildSnapshot(
	snapshot ProgramSnapshot,
	targetSets []WorkflowTargetSetState,
) (ProgramSnapshot, error) {
	if len(targetSets) == 0 ||
		snapshot.InterpreterID != WorkflowInterpreterID {
		return snapshot, nil
	}

	program, err := WorkflowProgramFromSnapshot(snapshot)
	if err != nil {
		return ProgramSnapshot{}, err
	}
	program.Scope.TargetSets = targetSets

	payload, err := canonicalWorkflowValue(program)
	if err != nil {
		return ProgramSnapshot{}, err
	}
	snapshot.Payload = payload
	return snapshot, nil
}

func retryCaptureChildCall(
	execution Execution,
	frame ProgramFrame,
	snapshot ProgramSnapshot,
) (ProgramSnapshot, error) {
	program, err := WorkflowProgramFromSnapshot(snapshot)
	if err != nil {
		return ProgramSnapshot{}, err
	}
	if len(program.Root.Steps) != 1 ||
		program.Root.Steps[0].Call == nil {
		return snapshot, nil
	}

	_, state, err := decodeWorkflowProgram(frame)
	if err != nil {
		return ProgramSnapshot{}, err
	}
	step := program.Root.Steps[0]
	item, found := retryAttemptCallWorkItem(
		execution,
		frame.ID,
		"step/"+step.ID,
	)
	if !found {
		return snapshot, nil
	}
	if step.Call.RetrySourceTurnID != "" {
		return snapshot, nil
	}

	input, contextValue, found := retryCapturedCallValues(item)
	if !found {
		return snapshot, nil
	}

	output := step
	call := *step.Call
	output.Call = &call
	if state.PendingTarget != "" {
		call.Target = WorkflowValue{
			Kind:    WorkflowValueLiteral,
			Literal: jsonutil.MustCanonicalValue(state.PendingTarget),
		}
	}
	call.Input = WorkflowValue{
		Kind:    WorkflowValueLiteral,
		Literal: input.Clone(),
	}
	call.Context = WorkflowValue{
		Kind:    WorkflowValueLiteral,
		Literal: contextValue.Clone(),
	}
	if len(call.PortInputs) == 0 {
		if len(item.PortInputs) != 0 {
			call.PortInputs = clonePortInputs(item.PortInputs)
		} else if item.Type == WorkItemTypeChildCall &&
			item.Input.ChildCall != nil &&
			item.Input.ChildCall.Completion.FrameID != "" {
			if childFrame := mutableFrame(
				&execution,
				item.Input.ChildCall.Completion.FrameID,
			); childFrame != nil && len(childFrame.PortInputs) != 0 {
				call.PortInputs = clonePortInputs(childFrame.PortInputs)
			}
		}
	}
	if call.LLMTemplate != nil || call.CapturedLLMInvocation != nil {
		interpreter, interpreterErr := NewWorkflowInterpreter()
		if interpreterErr != nil {
			return ProgramSnapshot{}, interpreterErr
		}
		invocation, invocationErr := interpreter.captureWorkflowCallInvocation(
			program,
			state,
			call,
		)
		if invocationErr != nil {
			return ProgramSnapshot{}, invocationErr
		}
		call.LLMTemplate = nil
		call.CapturedLLMInvocation = &invocation
	}
	if output.Effect != nil &&
		item.Effect.Kind == EffectKindKeyed {
		effect := *output.Effect
		output.Effect = &effect
		key := WorkflowValue{
			Kind:    WorkflowValueLiteral,
			Literal: jsonutil.MustCanonicalValue(item.Effect.IdempotencyKey),
		}
		output.Effect.Key = &key
	}
	program.Root.Steps[0] = output

	payload, err := canonicalWorkflowValue(program)
	if err != nil {
		return ProgramSnapshot{}, err
	}
	snapshot.Payload = payload
	return snapshot, nil
}

func retryAttemptCallWorkItem(
	execution Execution,
	root ProgramFrameID,
	path string,
) (WorkItem, bool) {
	for _, item := range slices.Backward(execution.WorkItems) {
		if item.ProgramPath != path {
			continue
		}
		if item.FrameID == root ||
			isDescendantFrame(execution, root, item.FrameID) {
			return item, true
		}
	}
	return WorkItem{}, false
}

func retryCapturedCallValues(
	item WorkItem,
) (input, contextValue jsonutil.CanonicalValue, found bool) {
	switch item.Type {
	case WorkItemTypeTool:
		if item.Input.Tool != nil {
			return item.Input.Tool.Invocation.Arguments.Clone(),
				jsonutil.MustCanonicalValue(map[string]any{}),
				true
		}

	case WorkItemTypeChildCall:
		if item.Input.ChildCall != nil {
			return item.Input.ChildCall.Input.Clone(),
				item.Input.ChildCall.Context.Clone(),
				true
		}
	default:
	}
	return nil, nil, false
}

func retryProgramEventTime(
	frame ProgramFrame,
	event ProgramEvent,
) time.Time {
	if !event.At.IsZero() {
		return event.At.UTC()
	}
	if !frame.UpdatedAt.IsZero() {
		return frame.UpdatedAt.UTC()
	}
	return frame.CreatedAt.UTC()
}

func encodeRetryProgramState(
	value retryProgramState,
) ProgramState {
	return ProgramState{
		Type:    BuiltinRetryBoundaryInterpreterID,
		Version: retryBoundaryInterpreterVersion,
		Data:    jsonutil.MustCanonicalValue(value),
	}
}

func (s retryProgramState) Validate() error {
	if s.Attempt < 0 {
		return errors.New("retry boundary attempt is invalid")
	}
	if s.ChildFrameID != "" {
		if err := validateID(
			"retry boundary child frame ID",
			string(s.ChildFrameID),
		); err != nil {
			return err
		}
	}
	if s.RetryWorkItemID != "" {
		if err := validateID(
			"retry boundary work item ID",
			string(s.RetryWorkItemID),
		); err != nil {
			return err
		}
		if s.RetryAt == nil || s.RetryAt.IsZero() {
			return errors.New("retry boundary backoff has no fire time")
		}
	}
	if s.ChildFrameID != "" && s.RetryWorkItemID != "" {
		return errors.New("retry boundary has child and backoff work")
	}
	if s.LastError != nil {
		if err := validateReconciliationError(s.LastError); err != nil {
			return err
		}
	}
	if s.CapturedChild != nil {
		if s.CapturedChild.InterpreterID == "" ||
			s.CapturedChild.InterpreterVersion == 0 ||
			!s.CapturedChild.Payload.Valid() {
			return errors.New(
				"retry boundary captured child program is invalid",
			)
		}
	}
	if s.BaseTurnRetrySourceTurnID != "" {
		if err := basesession.ValidateID(
			"retry boundary Base Turn source ID",
			string(s.BaseTurnRetrySourceTurnID),
		); err != nil {
			return err
		}
	}

	seen := make(map[AttemptID]struct{}, len(s.Attempts))
	for _, attempt := range s.Attempts {
		if attempt.ID == "" || attempt.Number < 1 ||
			attempt.FrameID == "" || attempt.StartedAt.IsZero() {
			return errors.New("retry boundary attempt is invalid")
		}
		if err := validateReconciliationError(attempt.Error); err != nil {
			return err
		}
		if _, duplicate := seen[attempt.ID]; duplicate {
			return errors.New("retry boundary attempt is duplicated")
		}
		seen[attempt.ID] = struct{}{}
	}
	if err := validateWorkflowCausalEffectWorkItemIDs(s.CausalEffectWorkItemIDs); err != nil {
		return err
	}
	return validateWorkflowTargetSetStates(s.TargetSets)
}
