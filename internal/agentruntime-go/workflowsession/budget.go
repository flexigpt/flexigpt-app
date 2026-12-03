package workflowsession

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	budgetErrorCode                 = "budget_limit_exceeded"
	budgetDeadlineErrorCode         = "execution_deadline_elapsed"
	budgetCostUnavailableErrorCode  = "cost_accounting_unavailable"
	budgetUsageUnavailableErrorCode = "usage_accounting_unavailable"
	budgetCleanupExpiredErrorCode   = "cleanup_deadline_elapsed"
	executionDeadlineTimerOperation = "session-v3 execution deadline"
	cleanupDeadlineTimerOperation   = "session-v3 cleanup deadline"
	budgetLabelStepExecutions       = "step executions"
	budgetLabelCallAttempts         = "call attempts"
	budgetLabelModelTokens          = "model tokens"
	budgetExceededPrefix            = "execution budget exceeded for "
	executionDeadlineElapsedMessage = "execution deadline elapsed"
)

type ExecutionBudgetUsage struct {
	StepExecutions int     `json:"stepExecutions"`
	CallAttempts   int     `json:"callAttempts"`
	ModelTokens    int     `json:"modelTokens"`
	MessageCount   int     `json:"messageCount"`
	MessageBytes   int     `json:"messageBytes"`
	EventCount     int     `json:"eventCount"`
	EventBytes     int     `json:"eventBytes"`
	Cost           float64 `json:"cost"`
}

type CleanupState struct {
	Active    bool            `json:"active"`
	StartedAt *time.Time      `json:"startedAt,omitempty"`
	Deadline  *time.Time      `json:"deadline,omitempty"`
	Stopping  bool            `json:"stopping,omitempty"`
	Expired   bool            `json:"expired,omitempty"`
	Primary   *SanitizedError `json:"primary,omitempty"`
}

func (u ExecutionBudgetUsage) Validate() error {
	for _, value := range []int{
		u.StepExecutions,
		u.CallAttempts,
		u.ModelTokens,
		u.MessageCount,
		u.MessageBytes,
		u.EventCount,
		u.EventBytes,
	} {
		if value < 0 {
			return errors.New("execution budget usage cannot be negative")
		}
	}
	if u.Cost < 0 {
		return errors.New("execution budget cost usage cannot be negative")
	}
	return nil
}

func (c CleanupState) Validate() error {
	if !c.Active {
		if c.StartedAt != nil || c.Deadline != nil ||
			c.Stopping || c.Expired || c.Primary != nil {
			return errors.New("inactive cleanup state has durable facts")
		}
		return nil
	}
	if c.StartedAt == nil || c.StartedAt.IsZero() {
		return errors.New("active cleanup state has no start time")
	}
	if c.Primary != nil {
		if strings.TrimSpace(c.Primary.Code) == "" ||
			strings.TrimSpace(c.Primary.Message) == "" ||
			!c.Primary.Details.Valid() {
			return errors.New("cleanup primary error is invalid")
		}
	}
	return nil
}

func initialExecutionBudget(
	budget ExecutionBudget,
	now time.Time,
) (ExecutionBudget, *time.Time, error) {
	if err := budget.Validate(); err != nil {
		return ExecutionBudget{}, nil, err
	}
	var deadline *time.Time
	if budget.Duration != "" {
		value, err := budget.Duration.Deadline(now)
		if err != nil {
			return ExecutionBudget{}, nil, err
		}
		deadline = &value
	}
	return cloneExecutionBudget(budget), deadline, nil
}

func narrowExecutionBudget(
	parent ExecutionBudget,
	child ExecutionBudget,
) (ExecutionBudget, error) {
	if err := parent.Validate(); err != nil {
		return ExecutionBudget{}, err
	}
	if err := child.Validate(); err != nil {
		return ExecutionBudget{}, err
	}

	output := cloneExecutionBudget(parent)
	narrowInteger := func(
		parentValue int,
		childValue int,
	) (int, error) {
		switch {
		case childValue == 0:
			return parentValue, nil
		case parentValue == 0:
			return childValue, nil
		case childValue <= parentValue:
			return childValue, nil
		default:
			return 0, errors.New("child execution budget widens an inherited limit")
		}
	}
	var err error
	for _, pair := range []struct {
		parent *int
		child  int
	}{
		{&output.StepExecutions, child.StepExecutions},
		{&output.CallAttempts, child.CallAttempts},
		{&output.WorkflowDepth, child.WorkflowDepth},
		{&output.Concurrency, child.Concurrency},
		{&output.ModelTokens, child.ModelTokens},
		{&output.MessageCount, child.MessageCount},
		{&output.MessageBytes, child.MessageBytes},
		{&output.EventCount, child.EventCount},
		{&output.EventBytes, child.EventBytes},
	} {
		*pair.parent, err = narrowInteger(*pair.parent, pair.child)
		if err != nil {
			return ExecutionBudget{}, err
		}
	}

	narrowDuration := func(
		parentValue WorkflowDuration,
		childValue WorkflowDuration,
	) (WorkflowDuration, error) {
		if childValue == "" {
			return parentValue, nil
		}
		if parentValue == "" {
			return childValue, nil
		}
		start := time.Unix(0, 0).UTC()
		parentDeadline, parentErr := parentValue.Deadline(start)
		childDeadline, childErr := childValue.Deadline(start)
		if parentErr != nil {
			return "", parentErr
		}
		if childErr != nil {
			return "", childErr
		}
		if childDeadline.After(parentDeadline) {
			return "", errors.New(
				"child execution budget widens an inherited duration",
			)
		}
		return childValue, nil
	}

	output.Duration, err = narrowDuration(parent.Duration, child.Duration)
	if err != nil {
		return ExecutionBudget{}, err
	}
	output.CleanupDuration, err = narrowDuration(
		parent.CleanupDuration,
		child.CleanupDuration,
	)
	if err != nil {
		return ExecutionBudget{}, err
	}

	switch {
	case child.Cost == nil:
	case output.Cost == nil:
		cost := *child.Cost
		output.Cost = &cost
	case child.Cost.Currency != output.Cost.Currency ||
		child.Cost.Amount > output.Cost.Amount:
		return ExecutionBudget{}, errors.New(
			"child execution budget widens an inherited cost limit",
		)
	default:
		cost := *child.Cost
		output.Cost = &cost
	}
	return output, output.Validate()
}

func (r *Runtime) reserveStepExecutionLocked(
	execution *Execution,
	item *WorkItem,
) error {
	if item == nil {
		return errors.New("work item budget owner is unavailable")
	}
	return r.reserveScopedBudgetLocked(
		execution,
		item,
		item.FrameID,
		budgetMetricRequest{
			Metric:    budgetMetricStepExecutions,
			Increment: 1,
			Label:     budgetLabelStepExecutions,
		},
	)
}

func (r *Runtime) reserveCallAttemptLocked(
	execution *Execution,
	item *WorkItem,
) error {
	if execution == nil || item == nil ||
		!workConsumesCallAttempt(item.Type) {
		return nil
	}

	// Cost is the only declared budget that this Runtime cannot account for
	// without a setup-owned meter. A nested item budget alone must not make
	// every child WorkItem fail before dispatch.
	if execution.Budget.Cost != nil ||
		(item.Budget != nil && item.Budget.Cost != nil) {
		return &SanitizedError{
			Code:     budgetCostUnavailableErrorCode,
			Category: ErrorCategoryLimit,
			Message:  "cost budgeting requires a setup-owned cost meter",
		}
	}
	return r.reserveScopedBudgetLocked(
		execution,
		item,
		item.FrameID,
		budgetMetricRequest{
			Metric:    budgetMetricCallAttempts,
			Increment: 1,
			Label:     budgetLabelCallAttempts,
		},
	)
}

func workConsumesCallAttempt(kind WorkItemType) bool {
	switch kind {
	case WorkItemTypeLLM,
		WorkItemTypeTool,
		WorkItemTypeService,
		WorkItemTypeActivity,
		WorkItemTypeChildCall,
		WorkItemTypeCompensation,
		WorkItemTypeReconciliation,
		WorkItemTypeTargetResolver:
		return true
	default:
		return false
	}
}

func checkBudgetCount(
	limit int,
	current int,
	increment int,
	label string,
) error {
	if limit == 0 || current+increment <= limit {
		return nil
	}
	return &SanitizedError{
		Code:     budgetErrorCode,
		Category: ErrorCategoryLimit,
		Message:  budgetExceededPrefix + label,
	}
}

func (r *Runtime) checkDispatchBudgetLocked(
	execution Execution,
	item WorkItem,
) error {
	if execution.Deadline != nil &&
		!r.now().Before(execution.Deadline.UTC()) &&
		!item.Cleanup {
		return &SanitizedError{
			Code:     budgetDeadlineErrorCode,
			Category: ErrorCategoryTimeout,
			Message:  "execution deadline elapsed before work dispatch",
		}
	}
	if execution.Cleanup.Active {
		if execution.Cleanup.Stopping && !item.Cleanup {
			return &SanitizedError{
				Code:     budgetErrorCode,
				Category: ErrorCategoryCancellation,
				Message:  "normal work is not allowed during cleanup",
			}
		}
		if item.Cleanup &&
			execution.Cleanup.Deadline != nil &&
			!r.now().Before(execution.Cleanup.Deadline.UTC()) {
			return &SanitizedError{
				Code:     budgetCleanupExpiredErrorCode,
				Category: ErrorCategoryTimeout,
				Message:  "cleanup deadline elapsed before work dispatch",
			}
		}
	}

	return nil
}

func activeBudgetWork(execution Execution) int {
	count := 0
	for _, item := range execution.WorkItems {
		switch item.State {
		case WorkItemStateBinding, WorkItemStateDispatched:
			count++
		default:
		}
	}
	return count
}

func activeFrameBudgetWork(
	execution Execution,
	frameID ProgramFrameID,
) int {
	count := 0
	for _, item := range execution.WorkItems {
		switch item.State {
		case WorkItemStateBinding, WorkItemStateDispatched:
		default:
			continue
		}
		if item.FrameID == frameID ||
			isDescendantFrame(execution, frameID, item.FrameID) {
			count++
		}
	}
	return count
}

func (r *Runtime) workConcurrencyAvailableLocked(
	execution Execution,
	item WorkItem,
) bool {
	if item.Cleanup {
		return true
	}
	if execution.Budget.Concurrency > 0 &&
		activeBudgetWork(execution) >= execution.Budget.Concurrency {
		return false
	}

	for _, frame := range budgetFrameChain(&execution, item.FrameID) {
		if frame.Budget == nil || frame.Budget.Concurrency == 0 {
			continue
		}
		if activeFrameBudgetWork(execution, frame.ID) >=
			frame.Budget.Concurrency {
			return false
		}
	}
	return true
}

func (r *Runtime) setBudgetConcurrencyWaitingLocked(
	item *WorkItem,
) {
	if r == nil || item == nil {
		return
	}
	r.resourceWaitSequence++
	item.State = WorkItemStateResourceWaiting
	item.BudgetConcurrencyWait = true
	item.ResourceWait = &ResourceWaitState{
		Reason:     ResourceWaitReasonConcurrency,
		Generation: r.resourceWaitSequence,
	}
	item.UpdatedAt = r.now()
}

func (r *Runtime) wakeBudgetConcurrencyWaitersLocked(
	execution *Execution,
) bool {
	if r == nil || execution == nil {
		return false
	}
	changed := false
	for index := range execution.WorkItems {
		item := &execution.WorkItems[index]
		if item.State != WorkItemStateResourceWaiting ||
			!item.BudgetConcurrencyWait ||
			item.ResourceWait == nil {
			continue
		}
		if item.ResourceWait.Reason != ResourceWaitReasonConcurrency {
			continue
		}
		if !r.workConcurrencyAvailableLocked(*execution, *item) {
			continue
		}
		r.cancelResourceWaitLocked(item.ID)
		item.State = WorkItemStateReady
		item.BudgetConcurrencyWait = false
		item.ResourceWait = nil
		item.UpdatedAt = r.now()
		changed = true
	}
	return changed
}

func (r *Runtime) reserveActivityBudgetLocked(
	execution *Execution,
	activity Activity,
) error {
	if execution == nil {
		return errors.New("execution budget owner is unavailable")
	}
	bytes, err := activityBudgetBytes(activity)
	if err != nil {
		return err
	}
	return r.reserveMessageBudgetForOwnerLocked(
		execution,
		activity.WorkItemID,
		activity.FrameID,
		bytes,
	)
}

func (r *Runtime) appendBudgetedActivityLocked(
	session *Session,
	execution *Execution,
	activity Activity,
) error {
	if session == nil || execution == nil {
		return errors.New("activity budget owner is unavailable")
	}
	if err := r.reserveActivityBudgetLocked(execution, activity); err != nil {
		return err
	}
	session.Timeline = append(session.Timeline, activity)
	return nil
}

func activityBudgetBytes(activity Activity) (int, error) {
	raw, err := jsonutil.EncodeCanonical(activity)
	if err != nil {
		return 0, err
	}
	return len(raw), nil
}

func (r *Runtime) consumeLLMUsageLocked(
	execution *Execution,
	item *WorkItem,
	output *WorkItemOutput,
) error {
	if execution == nil || item == nil {
		return errors.New("execution budget owner is unavailable")
	}

	requiresUsage := execution.Budget.ModelTokens > 0 ||
		(item.Budget != nil && item.Budget.ModelTokens > 0)
	if output == nil || output.LLM == nil || output.LLM.Usage == nil {
		if !requiresUsage {
			return nil
		}
		return &SanitizedError{
			Code:     budgetUsageUnavailableErrorCode,
			Category: ErrorCategoryLimit,
			Message:  "model token budgeting requires provider usage",
		}
	}

	raw, err := jsonutil.EncodeCanonical(output.LLM.Usage)
	if err != nil {
		return err
	}
	var usage struct {
		InputTokens      int `json:"inputTokens"`
		OutputTokens     int `json:"outputTokens"`
		PromptTokens     int `json:"promptTokens"`
		CompletionTokens int `json:"completionTokens"`
		TotalTokens      int `json:"totalTokens"`
	}
	if err := jsonutil.DecodeCanonicalInto(raw, &usage); err != nil {
		return err
	}
	tokens := usage.TotalTokens
	if tokens == 0 {
		tokens = usage.InputTokens + usage.OutputTokens
	}
	if tokens == 0 {
		tokens = usage.PromptTokens + usage.CompletionTokens
	}
	if tokens < 0 {
		return errors.New("provider usage has a negative token count")
	}
	return r.reserveScopedBudgetLocked(
		execution,
		item,
		item.FrameID,
		budgetMetricRequest{
			Metric:    budgetMetricModelTokens,
			Increment: tokens,
			Label:     budgetLabelModelTokens,
		},
	)
}

func budgetFailure(
	err error,
) (*SanitizedError, bool) {
	//nolint:errorlint // Type assertion on wrapped errors is not handled.
	value, found := err.(*SanitizedError)
	if !found || value == nil {
		return nil, false
	}
	return cloneWorkflowSanitizedError(value), true
}

func (r *Runtime) beginCleanupLocked(
	execution *Execution,
	primary *SanitizedError,
) {
	if execution == nil || execution.Cleanup.Active {
		return
	}
	now := r.now()
	execution.Cleanup.Active = true
	execution.Cleanup.StartedAt = &now
	execution.Cleanup.Primary = cloneWorkflowSanitizedError(primary)
	deadline := now
	if execution.Budget.CleanupDuration != "" {
		if value, err := execution.Budget.CleanupDuration.Deadline(now); err == nil {
			deadline = value
		}
	}
	execution.Cleanup.Deadline = &deadline
	r.rebaseCleanupDeadlinesLocked(execution)
}

// beginStoppingCleanupLocked is reserved for whole-Execution cancellation and
// deadline shutdown. Reconciliation and inner-scope cleanup remain resumable
// when the enclosing Execution is not stopping.
func (r *Runtime) beginStoppingCleanupLocked(
	execution *Execution,
	primary *SanitizedError,
) {
	if execution == nil {
		return
	}
	execution.Cleanup.Stopping = true
	r.beginCleanupLocked(execution, primary)
}

func (r *Runtime) rebaseCleanupDeadlinesLocked(
	execution *Execution,
) {
	if execution == nil ||
		!execution.Cleanup.Active ||
		execution.Cleanup.Deadline == nil {
		return
	}
	for index := range execution.ProgramFrames {
		frame := &execution.ProgramFrames[index]
		if frame.Status.Terminal() ||
			(!frame.Cleanup && !workflowFrameRunsCleanup(*frame)) {
			continue
		}
		frame.Deadline = cloneTime(execution.Cleanup.Deadline)
		frame.UpdatedAt = r.now()
	}
}

func (r *Runtime) cleanupDispatchAllowedLocked(
	execution Execution,
	item WorkItem,
) bool {
	if !execution.Cleanup.Active {
		return !execution.Controls.CancellationRequested
	}
	if execution.Cleanup.Expired {
		return false
	}
	if item.Cleanup &&
		execution.Cleanup.Deadline != nil &&
		!r.now().Before(execution.Cleanup.Deadline.UTC()) {
		return false
	}
	if !execution.Cleanup.Stopping {
		return true
	}
	return item.Cleanup
}

func (r *Runtime) cleanupOperationDeadlineLocked(
	execution Execution,
	candidate *time.Time,
) *time.Time {
	if !execution.Cleanup.Active {
		return cloneTime(candidate)
	}
	if candidate != nil && !r.now().Before(candidate.UTC()) {
		candidate = nil
	}
	return earlierDeadline(candidate, execution.Cleanup.Deadline)
}

func (r *Runtime) armExecutionDeadlineLocked(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	execution Execution,
) {
	if r == nil || execution.Deadline == nil || execution.ID == "" {
		return
	}
	timerCtx, armed := r.armDueTimeLocked(
		executionDeadlineDueTimeKey(execution.ID),
	)
	if !armed {
		return
	}

	deadline := execution.Deadline.UTC()
	r.launchAsync(
		executionDeadlineTimerOperation,
		func() {
			r.waitForExecutionDeadline(
				timerCtx,
				context.WithoutCancel(ctx),
				sessionID,
				executionID,
				deadline,
			)
		},
		nil,
	)
}

func (r *Runtime) cancelExecutionDeadlineLocked(
	executionID ExecutionID,
) {
	r.cancelDueTimeLocked(executionDeadlineDueTimeKey(executionID))
}

func (r *Runtime) armCleanupDeadlineLocked(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	execution Execution,
) {
	if r == nil ||
		!execution.Cleanup.Active ||
		execution.Cleanup.Deadline == nil ||
		execution.Cleanup.Expired ||
		execution.ID == "" {
		return
	}
	timerCtx, armed := r.armDueTimeLocked(
		cleanupDeadlineDueTimeKey(execution.ID),
	)
	if !armed {
		return
	}

	deadline := execution.Cleanup.Deadline.UTC()
	r.launchAsync(
		cleanupDeadlineTimerOperation,
		func() {
			r.waitForCleanupDeadline(
				timerCtx,
				context.WithoutCancel(ctx),
				sessionID,
				executionID,
				deadline,
			)
		},
		nil,
	)
}

func (r *Runtime) cancelCleanupDeadlineLocked(
	executionID ExecutionID,
) {
	r.cancelDueTimeLocked(cleanupDeadlineDueTimeKey(executionID))
}

func (r *Runtime) waitForCleanupDeadline(
	ctx context.Context,
	persistContext context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	deadline time.Time,
) {
	delay := deadline.Sub(r.now())
	timer := time.NewTimer(max(delay, 0))
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return
	case <-timer.C:
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil ||
		!execution.Cleanup.Active ||
		execution.Cleanup.Deadline == nil ||
		!execution.Cleanup.Deadline.Equal(deadline) ||
		execution.State.Terminal() {
		return
	}
	r.consumeDueTimeLocked(cleanupDeadlineDueTimeKey(executionID))

	now := r.now()
	execution.Cleanup.Expired = true
	expired := &SanitizedError{
		Code:     cleanupDeadlineExceededCode,
		Category: ErrorCategoryTimeout,
		Message:  cleanupDeadlineExceededMessage,
	}
	r.expireExecutionCleanupLocked(
		persistContext,
		session,
		executionID,
		now,
		expired,
	)
	_ = r.commitTerminalMutationLocked(
		persistContext,
		session,
		executionID,
		checkpointReasonCleanupDeadlineElapsed,
		RuntimeEventExecutionChanged,
	)
}

func (r *Runtime) expireExecutionCleanupLocked(
	ctx context.Context,
	session *Session,
	executionID ExecutionID,
	now time.Time,
	expired *SanitizedError,
) {
	execution := mutableSessionExecution(session, executionID)
	if execution == nil || execution.State.Terminal() {
		return
	}
	if !execution.Cleanup.Active {
		r.beginStoppingCleanupLocked(execution, expired)
	}
	execution.Cleanup.Expired = true
	execution.Cleanup.Primary = appendCleanupCause(
		execution.Cleanup.Primary,
		*expired,
	)

	for index := range execution.WorkItems {
		item := &execution.WorkItems[index]
		if item.State.Terminal() {
			continue
		}
		r.expireCleanupWorkItemLocked(execution, item, now, expired)
	}
	for index := range execution.Waits {
		wait := &execution.Waits[index]
		if wait.Status != WaitStatusPending &&
			wait.Status != WaitStatusResolving {
			continue
		}
		wait.Status = WaitStatusCancelled
		wait.Error = cloneWorkflowSanitizedError(expired)
		wait.UpdatedAt = now
		r.cancelWaitDeadlineLocked(wait.ID)
		delete(r.privateWaits, wait.ID)
	}
	for index := range execution.ProgramFrames {
		frame := &execution.ProgramFrames[index]
		if frame.Status.Terminal() {
			continue
		}
		frame.Status = ProgramFrameStateCancelled
		frame.Error = cloneWorkflowSanitizedError(expired)
		frame.Fork = nil
		frame.Joins = nil
		frame.UpdatedAt = now
		r.releaseFrameResourcesLocked(execution, frame.ID)
	}
	execution.ResourceLeases = nil
	for index := range execution.Effects {
		record := &execution.Effects[index]
		switch record.State {
		case CompensationStatePending:
			record.State = CompensationStateSkipped
			record.Error = cloneWorkflowSanitizedError(expired)
		case CompensationStateDispatching:
			record.State = CompensationStateUncertain
			record.Error = copyEffectError(expired, EffectStateCompensationFailed)
			if original := mutableWorkItem(execution, record.OriginalWorkItemID); original != nil &&
				original.EffectState == EffectStateCompensating {
				original.EffectState = EffectStateCompensationFailed
				original.UpdatedAt = now
			}
		default:
		}
	}

	r.cancelOwnedChildExecutionsLocked(
		ctx,
		session,
		executionID,
		cleanupDeadlineExceededMessage,
	)
	execution = mutableSessionExecution(session, executionID)
	if execution == nil {
		return
	}
	childIDs := append([]ExecutionID(nil), execution.ChildExecutionIDs...)
	for _, childID := range childIDs {
		child := mutableSessionExecution(session, childID)
		if child != nil && child.CancelWithParent && !child.State.Terminal() {
			r.expireExecutionCleanupLocked(ctx, session, childID, now, expired)
		}
	}
	execution = mutableSessionExecution(session, executionID)
	if execution == nil || execution.State.Terminal() {
		return
	}

	outcome := ExecutionOutcome{
		Kind:        ExecutionOutcomeFailed,
		Code:        cleanupDeadlineExceededCode,
		Message:     cleanupDeadlineExceededMessage,
		Error:       cloneWorkflowSanitizedError(execution.Cleanup.Primary),
		CompletedAt: now,
	}
	if execution.Controls.CancellationRequested {
		outcome.Kind = ExecutionOutcomeCancelled
	}
	r.completeExecutionLocked(ctx, session, execution, outcome)
}

func (r *Runtime) expireCleanupWorkItemLocked(
	execution *Execution,
	item *WorkItem,
	now time.Time,
	expired *SanitizedError,
) {
	if execution == nil || item == nil || item.State.Terminal() {
		return
	}

	if cancel := r.cancels[item.ID]; cancel != nil {
		cancel()
		delete(r.cancels, item.ID)
	}
	r.cancelResourceWaitLocked(item.ID)
	r.cancelRetryLocked(item.ID)
	delete(r.privateBindings, item.ID)

	if item.WaitID != "" {
		if wait := mutableWait(execution, item.WaitID); wait != nil &&
			(wait.Status == WaitStatusPending || wait.Status == WaitStatusResolving) {
			wait.Status = WaitStatusCancelled
			wait.Error = cloneWorkflowSanitizedError(expired)
			wait.UpdatedAt = now
			r.cancelWaitDeadlineLocked(wait.ID)
			delete(r.privateWaits, wait.ID)
		}
		item.WaitID = ""
	}

	effectState := EffectStateConfirmedNotApplied
	attemptState := AttemptStateCancelled
	if item.State == WorkItemStateDispatched &&
		item.Effect.Kind != EffectKindRead {
		effectState = EffectStateUncertain
		attemptState = AttemptStateUncertain
		item.State = WorkItemStateUncertain
	} else {
		item.State = WorkItemStateCancelled
	}
	if item.Effect.Kind == EffectKindRead {
		effectState = EffectStateNotApplicable
	}
	item.EffectState = effectState
	item.Error = copyEffectError(expired, effectState)
	item.Output = nil
	item.CompletedAt = &now
	item.UpdatedAt = now

	if attempt := activeAttempt(execution, item.ID); attempt != nil {
		attempt.State = attemptState
		attempt.EffectState = effectState
		attempt.Error = copyEffectError(expired, effectState)
		attempt.Receipt = nil
		attempt.FinishedAt = &now
	}

	released := r.releaseWorkResourcesLocked(execution, item.ID)
	r.wakeResourceWaitersLocked(execution, released)
}

func appendCleanupCause(
	primary *SanitizedError,
	cause SanitizedError,
) *SanitizedError {
	if primary == nil {
		return cloneWorkflowSanitizedError(&cause)
	}
	return appendWorkflowErrorCause(primary, cause)
}

func hasOutstandingCleanup(execution Execution) bool {
	for _, item := range execution.WorkItems {
		if item.Cleanup && !item.State.Terminal() {
			return true
		}
	}
	for _, frame := range execution.ProgramFrames {
		if workflowFrameRunsCleanup(frame) && !frame.Status.Terminal() {
			return true
		}
	}
	return false
}

func (r *Runtime) finishResumableCleanupLocked(
	execution *Execution,
) bool {
	if execution == nil ||
		!execution.Cleanup.Active ||
		execution.Cleanup.Stopping ||
		hasOutstandingCleanup(*execution) {
		return false
	}
	r.cancelCleanupDeadlineLocked(execution.ID)
	execution.Cleanup = CleanupState{}
	return true
}

func (r *Runtime) waitForExecutionDeadline(
	ctx context.Context,
	persistContext context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	deadline time.Time,
) {
	delay := deadline.Sub(r.now())
	timer := time.NewTimer(max(delay, 0))
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return
	case <-timer.C:
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil || execution.Deadline == nil ||
		!execution.Deadline.Equal(deadline) ||
		execution.State.Terminal() {
		return
	}
	r.consumeDueTimeLocked(executionDeadlineDueTimeKey(executionID))

	execution.Controls.CancellationRequested = true
	execution.State = ExecutionStateCancelling
	primary := &SanitizedError{
		Code:     budgetDeadlineErrorCode,
		Category: ErrorCategoryTimeout,
		Message:  executionDeadlineElapsedMessage,
	}
	r.beginStoppingCleanupLocked(execution, primary)
	r.cancelOwnedChildExecutionsLocked(
		persistContext,
		session,
		executionID,
		executionDeadlineElapsedMessage,
	)

	workItemIDs := make([]WorkItemID, 0, len(execution.WorkItems))
	for _, item := range execution.WorkItems {
		if item.Cleanup || item.State.Terminal() {
			continue
		}
		workItemIDs = append(workItemIDs, item.ID)
	}
	for _, workItemID := range workItemIDs {
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return
		}
		item := mutableWorkItem(execution, workItemID)
		if item == nil || item.Cleanup || item.State.Terminal() {
			continue
		}
		switch item.State {
		case WorkItemStateReady,
			WorkItemStateBinding,
			WorkItemStateResourceWaiting,
			WorkItemStateRetryWaiting,
			WorkItemStateWaiting:
			execution = r.settleUndispatchedWorkLocked(
				session,
				execution,
				item,
				WorkItemStateCancelled,
				primary,
				false,
			)
			if execution == nil {
				return
			}
		case WorkItemStateDispatched:
			if cancel := r.cancels[item.ID]; cancel != nil {
				cancel()
				delete(r.cancels, item.ID)
			}
		default:
		}
	}
	execution = mutableSessionExecution(session, executionID)
	if execution == nil {
		return
	}
	frameIDs := make([]ProgramFrameID, 0, len(execution.ProgramFrames))
	for _, frame := range execution.ProgramFrames {
		if frame.Status.Terminal() || workflowFrameRunsCleanup(frame) {
			continue
		}
		frameIDs = append(frameIDs, frame.ID)
	}
	for _, frameID := range frameIDs {
		if frame := mutableFrame(execution, frameID); frame != nil {
			r.releaseFrameResourcesLocked(execution, frame.ID)
			frame.CancellationRequested = true
		}
	}
	_ = r.commitTerminalMutationLocked(
		persistContext,
		session,
		executionID,
		checkpointReasonExecutionDeadlineElapsed,
		RuntimeEventExecutionChanged,
	)
}
