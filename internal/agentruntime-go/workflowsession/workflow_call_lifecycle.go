package workflowsession

import (
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const workflowStartReceiptSystem = "workflow-start"

type WorkflowChildLifetime string

const (
	WorkflowChildLifetimeAttached    WorkflowChildLifetime = "attached"
	WorkflowChildLifetimeIndependent WorkflowChildLifetime = "independent"
)

type WorkflowStartOutput struct {
	Handle   CompletionHandle      `json:"handle"`
	Lifetime WorkflowChildLifetime `json:"lifetime"`
}

type WorkflowCancelOutput struct {
	Handle    CompletionHandle        `json:"handle"`
	Requested bool                    `json:"requested"`
	Reason    jsonutil.CanonicalValue `json:"reason,omitempty"`
}

func (i *WorkflowInterpreter) startCall(
	frame ProgramFrame,
	program WorkflowProgram,
	state WorkflowState,
	path string,
	step WorkflowStep,
	targetName string,
	target WorkflowTarget,
	input jsonutil.CanonicalValue,
	effect EffectContract,
	contextValue jsonutil.CanonicalValue,
	call WorkflowCall,
	ports []PortPlan,
	budget *ExecutionBudget,
) (ProgramTransition, error) {
	lifetime := call.Lifetime
	if lifetime == "" {
		lifetime = WorkflowChildLifetimeAttached
	}
	if lifetime != WorkflowChildLifetimeAttached &&
		lifetime != WorkflowChildLifetimeIndependent {
		return workflowFailure(
			state,
			"workflow_start_lifetime_invalid",
			"workflow start has an invalid child lifetime",
		)
	}

	for _, contract := range []*WorkflowCallableInterface{
		target.Contract,
		call.Contract,
		call.SetContract,
	} {
		if contract == nil || len(contract.Modes) == 0 {
			continue
		}
		if !slices.Contains(contract.Modes, WorkflowCallModeStart) {
			return workflowFailure(
				state,
				"workflow_start_unavailable",
				"started calls require a start-compatible target implementation",
			)
		}
	}

	ownership, err := i.childOwnership(
		program,
		state,
		call,
		lifetime,
	)
	if err != nil {
		return workflowFailure(state, "workflow_start_ownership_invalid", err.Error())
	}

	frameID := ProgramFrameID(
		string(frame.ID) + ":" + path + ":started",
	)
	executionID := ExecutionID("")
	handle := CompletionHandle{FrameID: frameID}
	intentLifetime := ChildFrameLifetimeAttached
	if lifetime == WorkflowChildLifetimeIndependent {
		executionID = ExecutionID(string(frame.ID) + ":" + path + ":execution")
		handle = CompletionHandle{ExecutionID: executionID}
		intentLifetime = ChildFrameLifetimeIndependent
	}
	if err := handle.Validate(); err != nil {
		return ProgramTransition{}, err
	}

	childCall := call
	childCall.Mode = WorkflowCallModeInvoke
	childCall.Lifetime = ""
	childCall.Conversation = nil
	childCall.Ownership = nil
	childCall.Ports = append([]WorkflowPortBinding(nil), call.Ports...)
	childCall.OnCompletion = ""
	childCall.InternalLifecycleChild = true
	childCall.Target = WorkflowValue{
		Kind:    WorkflowValueLiteral,
		Literal: jsonutil.MustCanonicalValue(targetName),
	}
	childCall.Input = WorkflowValue{
		Kind:    WorkflowValueLiteral,
		Literal: input.Clone(),
	}
	childCall.Context = WorkflowValue{
		Kind:    WorkflowValueLiteral,
		Literal: contextValue.Clone(),
	}
	childCall.AllowedTargets = append(
		[]string(nil),
		call.AllowedTargets...,
	)
	childCall.PortInputs = clonePortInputs(call.PortInputs)

	if childCall.LLMTemplate != nil ||
		childCall.CapturedLLMInvocation != nil {
		invocation, invocationErr := i.captureWorkflowCallInvocation(
			program,
			state,
			childCall,
		)
		if invocationErr != nil {
			return workflowFailure(
				state,
				"workflow_start_prepare_failed",
				invocationErr.Error(),
			)
		}
		childCall.LLMTemplate = nil
		childCall.CapturedLLMInvocation = &invocation
	}

	childEffect := cloneWorkflowStepEffect(step.Effect)
	if childEffect != nil && effect.Kind == EffectKindKeyed {
		key := WorkflowValue{
			Kind:    WorkflowValueLiteral,
			Literal: jsonutil.MustCanonicalValue(effect.IdempotencyKey),
		}
		childEffect.Key = &key
	}
	childOutputSchema := jsonutil.CanonicalValue(nil)
	for _, contract := range []*WorkflowCallableInterface{
		target.Contract,
		call.Contract,
		call.SetContract,
	} {
		if contract != nil && len(contract.OutputSchema) != 0 {
			childOutputSchema = contract.OutputSchema.Clone()
			break
		}
	}
	childStep := WorkflowStep{
		ID:              "invoke",
		DeclarationPath: step.DeclarationPath,
		Timeout:         step.Timeout,
		Retry:           cloneWorkflowRetryPolicy(step.Retry),
		Effect:          childEffect,
		Claims:          append([]WorkflowResourceClaim(nil), step.Claims...),
		Limits:          cloneBudget(step.Limits),
		OutputSchema:    childOutputSchema,
		Call:            &childCall,
	}
	childBlock := WorkflowBlock{
		DeclarationPath: step.DeclarationPath,
		Steps:           []WorkflowStep{childStep},
		Output: WorkflowValue{
			Kind:       WorkflowValueExpression,
			Expression: "steps.invoke.output",
		},
	}

	childProgram, err := i.childBlockProgram(
		frame,
		program,
		state,
		childBlock,
		false,
		nil,
		nil,
		nil,
	)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_start_prepare_failed",
			err.Error(),
		)
	}

	output := jsonutil.MustCanonicalValue(WorkflowStartOutput{
		Handle:   handle,
		Lifetime: lifetime,
	})
	if err := validateWorkflowSchema(step.OutputSchema, output); err != nil {
		return workflowFailure(
			state,
			"workflow_start_output_invalid",
			err.Error(),
		)
	}
	receiptReference := string(frameID)
	if executionID != "" {
		receiptReference = string(executionID)
	}
	receipt := &ExternalReceipt{
		System:      workflowStartReceiptSystem,
		Reference:   receiptReference,
		ConfirmedAt: state.LogicalTime,
		EffectState: EffectStateNotApplicable,
	}
	if err := validateWorkflowCallReceiptForTarget(
		program,
		targetName,
		step,
		receipt,
	); err != nil {
		return workflowFailure(
			state,
			"workflow_start_receipt_invalid",
			err.Error(),
		)
	}
	declarationPath := state.PendingDeclarationPath
	if err := state.recordOutcome(WorkflowStepOutcome{
		ID:              step.ID,
		Status:          WorkflowStepOutcomeSucceeded,
		Output:          output,
		Target:          targetName,
		Receipt:         cloneReconciliationReceipt(receipt),
		Effect:          EffectStateNotApplicable,
		DeclarationPath: declarationPath,
	}); err != nil {
		return workflowFailure(
			state,
			"workflow_state_invalid",
			err.Error(),
		)
	}

	state.Index++
	state.clearPendingStep()

	transition, err := workflowTransition(
		state,
		nil,
		nil,
		nil,
	)
	if err != nil {
		return ProgramTransition{}, err
	}
	transition.Frames = []ProgramFrameIntent{{
		ID:              frameID,
		ExecutionID:     executionID,
		Path:            path + "/started",
		DeclarationPath: declarationPath,
		Program:         childProgram,
		Deadline:        cloneTime(state.Deadline),
		Budget:          cloneBudget(budget),
		Lifetime:        intentLifetime,
		Cleanup:         frame.Cleanup || program.Scope.Cleanup || workflowProgramRunsCleanup(childProgram),
		WorkflowNesting: false,
		Ownership:       &ownership,
		Ports:           clonePortPlans(ports),
		PortInputs:      clonePortInputs(call.PortInputs),
		PortDelivery:    FramePortDeliveryModeForwardOnly,
		Evaluation: &EvaluationBoundary{
			DeclarationPath: declarationPath,
			LogicalTime:     state.LogicalTime.UTC(),
			Messages:        state.Messages.Clone(),
		},
	}}
	transition.ContinueParent = true
	return transition, nil
}

func (i *WorkflowInterpreter) childOwnership(
	program WorkflowProgram,
	state WorkflowState,
	call WorkflowCall,
	lifetime WorkflowChildLifetime,
) (ChildExecutionOwnership, error) {
	value := ChildExecutionOwnership{
		CancelWithParent: lifetime == WorkflowChildLifetimeAttached,
	}
	if call.Ownership == nil {
		return value, nil
	}

	owner, err := i.stringValue(call.Ownership.Owner, program, state)
	if err != nil {
		return ChildExecutionOwnership{}, err
	}
	value.Owner = owner
	value.CancelWithParent = call.Ownership.CancelWithParent
	value.Budget = call.Ownership.Budget
	if err := value.Budget.Validate(); err != nil {
		return ChildExecutionOwnership{}, err
	}
	return value, nil
}

func (i *WorkflowInterpreter) cancelCall(
	program WorkflowProgram,
	state WorkflowState,
	path string,
	step WorkflowStep,
	spec WorkflowCancel,
) (ProgramTransition, error) {
	handleValue, err := i.evaluate(spec.Handle, program, state)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_cancel_invalid",
			err.Error(),
		)
	}

	handle, err := jsonutil.DecodeCanonicalValue[CompletionHandle](handleValue)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_cancel_invalid",
			"workflow cancel handle is invalid",
		)
	}
	if err := handle.Validate(); err != nil {
		return workflowFailure(
			state,
			"workflow_cancel_invalid",
			err.Error(),
		)
	}
	if handle.WorkItemID == "" &&
		handle.FrameID == "" &&
		handle.ExecutionID == "" {
		return workflowFailure(
			state,
			"workflow_cancel_invalid",
			"workflow cancel requires a work item, child frame, or execution handle",
		)
	}

	var reason jsonutil.CanonicalValue
	if spec.Reason != nil {
		reason, err = i.evaluate(*spec.Reason, program, state)
		if err != nil {
			return workflowFailure(
				state,
				"workflow_cancel_invalid",
				err.Error(),
			)
		}
	}

	output := jsonutil.MustCanonicalValue(WorkflowCancelOutput{
		Handle:    handle,
		Requested: true,
		Reason:    reason,
	})
	if err := validateWorkflowSchema(step.OutputSchema, output); err != nil {
		return workflowFailure(
			state,
			"workflow_cancel_output_invalid",
			err.Error(),
		)
	}
	if err := state.recordOutcome(WorkflowStepOutcome{
		ID:              step.ID,
		Status:          WorkflowStepOutcomeSucceeded,
		Output:          output,
		DeclarationPath: state.PendingDeclarationPath,
	}); err != nil {
		return workflowFailure(
			state,
			"workflow_state_invalid",
			err.Error(),
		)
	}

	state.Index++
	state.clearPendingStep()

	transition, err := workflowTransition(
		state,
		nil,
		nil,
		nil,
	)
	if err != nil {
		return ProgramTransition{}, err
	}
	if handle.FrameID != "" {
		transition.CancelChildFrameIDs = []ProgramFrameID{handle.FrameID}
	}
	if handle.ExecutionID != "" {
		transition.CancelChildExecutionIDs = []ExecutionID{
			handle.ExecutionID,
		}
	}
	if handle.WorkItemID != "" {
		transition.CancelWorkItemIDs = []WorkItemID{
			handle.WorkItemID,
		}
	}
	transition.ContinueParent = true
	return transition, nil
}

func cloneWorkflowStepEffect(
	value *WorkflowStepEffect,
) *WorkflowStepEffect {
	if value == nil {
		return nil
	}

	output := *value
	if value.Key != nil {
		key := cloneWorkflowValue(*value.Key)
		output.Key = &key
	}
	output.Reconcile = cloneWorkflowBlock(value.Reconcile)
	output.Compensate = cloneWorkflowBlock(value.Compensate)
	return &output
}
