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
