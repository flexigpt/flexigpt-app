package workflowsession

import (
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// ApplyProgramTurnLimits applies one caller-provided Base Turn limit to every
// typed Model or Agent invocation in an already prepared Workflow program.
// The program snapshot is rebuilt immediately, so the request-owned limit
// value is not retained as mutable runtime state.
func ApplyProgramTurnLimits(
	snapshot *ProgramSnapshot,
	limits *basesession.TurnLimits,
) error {
	if snapshot == nil {
		return errors.New("workflow program snapshot is unavailable")
	}
	if limits == nil {
		return nil
	}

	program, err := WorkflowProgramFromSnapshot(*snapshot)
	if err != nil {
		return err
	}
	if err := applyProgramTurnLimits(&program, limits); err != nil {
		return err
	}

	payload, err := canonicalWorkflowValue(program)
	if err != nil {
		return err
	}
	snapshot.Payload = payload
	return nil
}

func applyProgramTurnLimits(
	program *WorkflowProgram,
	limits *basesession.TurnLimits,
) error {
	if program == nil {
		return errors.New("workflow program is unavailable")
	}

	if err := WalkWorkflowBlock(
		&program.Root,
		WorkflowTreeVisitor{
			OnStep: func(node WorkflowStepNode) error {
				if node.Step.Call == nil {
					return nil
				}
				if node.Step.Call.LLMTemplate != nil {
					node.Step.Call.LLMTemplate.TurnLimits = limits
				}
				if node.Step.Call.CapturedLLMInvocation != nil {
					node.Step.Call.CapturedLLMInvocation.TurnLimits = limits
				}
				return nil
			},
		},
	); err != nil {
		return err
	}

	for name, target := range program.Targets {
		if target.NestedProgram == nil {
			continue
		}

		nested := *target.NestedProgram
		if err := ApplyProgramTurnLimits(&nested, limits); err != nil {
			return err
		}
		target.NestedProgram = &nested
		program.Targets[name] = target
	}

	return program.Validate()
}
