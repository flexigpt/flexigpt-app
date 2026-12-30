package workflowsession

import (
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// CompactStateForPersistence migrates legacy Workflow payloads that embedded
// Base conversation provider-input snapshots. New submissions do not create
// these payloads. This function is used only by the background document
// migration, not by the normal checkpoint path.
func CompactStateForPersistence(state *State) (bool, error) {
	if state == nil {
		return false, nil
	}

	changed := false
	for index := range state.Submissions {
		submission := &state.Submissions[index]
		if submission.PreparedInput != nil &&
			basesession.CompactConversationMessageForPersistence(
				&submission.PreparedInput.Current,
			) {
			changed = true
		}
		compacted, err := compactProgramSnapshotForPersistence(
			&submission.Program,
		)
		if err != nil {
			return changed, err
		}
		if compacted {
			changed = true
		}
	}

	for index := range state.Publications {
		for messageIndex := range state.Publications[index].Messages {
			if basesession.CompactConversationMessageForPersistence(
				&state.Publications[index].Messages[messageIndex],
			) {
				changed = true
			}
		}
	}

	for executionIndex := range state.Executions {
		execution := &state.Executions[executionIndex]
		if CompactTerminalExecutionForPersistence(execution) {
			changed = true
		}
		for frameIndex := range execution.ProgramFrames {
			compacted, err := compactProgramSnapshotForPersistence(
				&execution.ProgramFrames[frameIndex].Program,
			)
			if err != nil {
				return changed, err
			}
			if compacted {
				changed = true
			}
		}
		for itemIndex := range execution.WorkItems {
			work := execution.WorkItems[itemIndex].Input.BaseTurn
			if work == nil || work.Admission == nil {
				continue
			}
			if compactBaseTurnAdmissionForPersistence(work.Admission) {
				changed = true
			}
		}
	}

	for index := range state.Triggers {
		compacted, err := compactProgramSnapshotForPersistence(
			&state.Triggers[index].Program,
		)
		if err != nil {
			return changed, err
		}
		if compacted {
			changed = true
		}
	}
	return changed, nil
}

// CompactTerminalExecutionForPersistence removes captured interaction and
// invocation payloads after all WorkItems in an Execution are terminal.
// Execution output, receipts, Tool state, and root Workflow result remain.
func CompactTerminalExecutionForPersistence(
	execution *Execution,
) bool {
	if execution == nil ||
		!execution.State.Terminal() ||
		execution.PersistenceCompacted {
		return false
	}

	changed := false
	for frameIndex := range execution.ProgramFrames {
		frame := &execution.ProgramFrames[frameIndex]
		compacted, err := compactTerminalProgramSnapshotForPersistence(
			&frame.Program,
		)
		if err != nil {
			return changed
		}
		if compacted {
			changed = true
		}
		if compactTerminalWorkflowFrameState(frame) {
			changed = true
		}
	}

	for itemIndex := range execution.WorkItems {
		item := &execution.WorkItems[itemIndex]
		if item.Type != WorkItemTypeBaseTurn {
			continue
		}
		if compactBaseTurnWorkOutput(item.Output) {
			changed = true
		}
	}
	for attemptIndex := range execution.Attempts {
		attempt := &execution.Attempts[attemptIndex]
		item := mutableWorkItem(execution, attempt.WorkItemID)
		if item == nil || item.Type != WorkItemTypeBaseTurn {
			continue
		}
		if compactBaseTurnWorkOutput(attempt.Output) {
			changed = true
		}
	}

	execution.PersistenceCompacted = changed
	return changed
}

func compactTerminalProgramSnapshotForPersistence(
	snapshot *ProgramSnapshot,
) (bool, error) {
	if snapshot == nil || snapshot.InterpreterID == "" {
		return false, nil
	}

	switch snapshot.InterpreterID {
	case WorkflowInterpreterID:
		program, err := WorkflowProgramFromSnapshot(*snapshot)
		if err != nil {
			return false, err
		}

		changed := false
		if program.Scope.Interaction != nil {
			program.Scope.Interaction = nil
			changed = true
		}
		if program.Scope.Context != nil {
			program.Scope.Context = nil
			changed = true
		}
		if len(program.Scope.Ports) != 0 {
			program.Scope.Ports = nil
			changed = true
		}
		if len(program.Scope.Attachments) != 0 {
			program.Scope.Attachments = nil
			changed = true
		}
		if len(program.Scope.OuterOutcomes) != 0 {
			program.Scope.OuterOutcomes = nil
			changed = true
		}
		if len(program.Scope.OuterSubscriptions) != 0 {
			program.Scope.OuterSubscriptions = nil
			changed = true
		}

		for name, target := range program.Targets {
			if target.NestedProgram == nil {
				continue
			}
			nestedChanged, nestedErr := compactTerminalProgramSnapshotForPersistence(
				target.NestedProgram,
			)
			if nestedErr != nil {
				return changed, nestedErr
			}
			if nestedChanged {
				program.Targets[name] = target
				changed = true
			}
		}

		if err := WalkWorkflowBlock(
			&program.Root,
			WorkflowTreeVisitor{
				OnStep: func(node WorkflowStepNode) error {
					if node.Step.Call != nil &&
						node.Step.Call.CapturedLLMInvocation != nil {
						node.Step.Call.CapturedLLMInvocation = nil
						changed = true
					}
					return nil
				},
			},
		); err != nil {
			return changed, err
		}
		if !changed {
			return false, nil
		}

		payload, err := canonicalWorkflowValue(program)
		if err != nil {
			return false, err
		}
		snapshot.Payload = payload
		return true, nil

	case BuiltinRetryBoundaryInterpreterID:
		var payload retryProgramPayload
		if err := jsonutil.DecodeCanonicalInto(
			snapshot.Payload,
			&payload,
		); err != nil {
			return false, err
		}
		changed, err := compactTerminalProgramSnapshotForPersistence(
			&payload.Child,
		)
		if err != nil || !changed {
			return changed, err
		}
		value, err := canonicalWorkflowValue(payload)
		if err != nil {
			return false, err
		}
		snapshot.Payload = value
		return true, nil

	default:
		return false, nil
	}
}

func compactTerminalWorkflowFrameState(
	frame *ProgramFrame,
) bool {
	if frame == nil ||
		frame.Program.InterpreterID != WorkflowInterpreterID {
		return false
	}

	_, state, err := decodeWorkflowProgram(*frame)
	if err != nil {
		return false
	}
	changed := false
	emptyMessages := jsonutil.MustCanonicalValue(
		map[string][]WorkflowChannelMessageSnapshot{},
	)
	if !canonicalValuesEqual(state.Messages, emptyMessages) {
		state.Messages = emptyMessages
		changed = true
	}
	if len(state.Subscriptions) != 0 {
		state.Subscriptions = nil
		changed = true
	}
	for index := range state.Outcomes {
		value, compacted := compactBaseTurnOutputValue(
			state.Outcomes[index].Output,
		)
		if compacted {
			state.Outcomes[index].Output = value
			changed = true
		}
	}
	if !changed {
		return false
	}

	next, err := encodeWorkflowProgramState(state)
	if err != nil {
		return false
	}
	frame.State = next
	return true
}

func compactBaseTurnWorkOutput(value *WorkItemOutput) bool {
	if value == nil {
		return false
	}

	changed := false
	if value.BaseTurn != nil && value.BaseTurn.Text != "" {
		value.BaseTurn.Text = ""
		changed = true
	}
	if compacted, found := compactBaseTurnOutputValue(value.Value); found {
		value.Value = compacted
		changed = true
	}
	return changed
}

func compactBaseTurnOutputValue(
	value jsonutil.CanonicalValue,
) (jsonutil.CanonicalValue, bool) {
	var output BaseTurnOutput
	if err := jsonutil.DecodeCanonicalInto(value, &output); err != nil ||
		output.TurnID == "" ||
		output.Text == "" {
		return value, false
	}

	output.Text = ""
	compacted, err := canonicalWorkflowValue(output)
	if err != nil {
		return value, false
	}
	return compacted, true
}

func compactBaseTurnAdmissionForPersistence(
	admission *BaseTurnAdmission,
) bool {
	if admission == nil {
		return false
	}

	changed := admission.Current != nil &&
		basesession.CompactConversationMessageForPersistence(
			admission.Current,
		)
	for index := range admission.History {
		if basesession.CompactConversationMessageForPersistence(
			&admission.History[index],
		) {
			changed = true
		}
	}
	return changed
}

func compactProgramSnapshotForPersistence(
	snapshot *ProgramSnapshot,
) (bool, error) {
	if snapshot == nil || snapshot.InterpreterID == "" {
		return false, nil
	}

	switch snapshot.InterpreterID {
	case WorkflowInterpreterID:
		program, err := WorkflowProgramFromSnapshot(*snapshot)
		if err != nil {
			return false, err
		}
		changed, err := compactWorkflowProgramForPersistence(&program)
		if err != nil || !changed {
			return changed, err
		}
		payload, err := canonicalWorkflowValue(program)
		if err != nil {
			return false, err
		}
		snapshot.Payload = payload
		return true, nil

	case BuiltinRetryBoundaryInterpreterID:
		var payload retryProgramPayload
		if err := jsonutil.DecodeCanonicalInto(
			snapshot.Payload,
			&payload,
		); err != nil {
			return false, err
		}
		changed, err := compactProgramSnapshotForPersistence(
			&payload.Child,
		)
		if err != nil || !changed {
			return changed, err
		}
		value, err := canonicalWorkflowValue(payload)
		if err != nil {
			return false, err
		}
		snapshot.Payload = value
		return true, nil

	default:
		return false, nil
	}
}

func compactWorkflowProgramForPersistence(
	program *WorkflowProgram,
) (bool, error) {
	if program == nil {
		return false, nil
	}

	changed := compactWorkflowInteractionForPersistence(
		program.Scope.Interaction,
	)
	for name, target := range program.Targets {
		if target.NestedProgram == nil {
			continue
		}
		compacted, err := compactProgramSnapshotForPersistence(
			target.NestedProgram,
		)
		if err != nil {
			return changed, err
		}
		if compacted {
			program.Targets[name] = target
			changed = true
		}
	}

	err := WalkWorkflowBlock(
		&program.Root,
		WorkflowTreeVisitor{
			OnStep: func(node WorkflowStepNode) error {
				if compactWorkflowCallMessages(node.Step.Call) {
					changed = true
				}
				return nil
			},
		},
	)
	if err != nil {
		return changed, err
	}
	return changed, nil
}

func compactWorkflowInteractionForPersistence(
	value *WorkflowInteraction,
) bool {
	if value == nil {
		return false
	}

	changed := value.Message != nil &&
		basesession.CompactConversationMessageForPersistence(
			value.Message,
		)
	for index := range value.History {
		if basesession.CompactConversationMessageForPersistence(
			&value.History[index],
		) {
			changed = true
		}
	}
	return changed
}

func compactWorkflowCallMessages(call *WorkflowCall) bool {
	if call == nil {
		return false
	}

	changed := false
	if call.LLMTemplate != nil {
		for segmentIndex := range call.LLMTemplate.MessageSegments {
			if compactWorkflowLLMMessages(
				call.LLMTemplate.MessageSegments[segmentIndex].Messages,
			) {
				changed = true
			}
		}
	}
	if call.CapturedLLMInvocation != nil &&
		compactWorkflowLLMMessages(
			call.CapturedLLMInvocation.Messages,
		) {
		changed = true
	}
	return changed
}

func compactWorkflowLLMMessages(
	values []WorkflowLLMMessage,
) bool {
	changed := false
	for index := range values {
		if values[index].Message == nil {
			continue
		}
		if basesession.CompactConversationMessageForPersistence(
			values[index].Message,
		) {
			changed = true
		}
	}
	return changed
}
