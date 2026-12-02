package workflowruntime

import (
	"errors"
	"fmt"
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowMachine(
	document workflowv1.WorkflowDocument,
	input workflowv1.Machine,
) (workflowsessionRuntime.WorkflowMachine, error) {
	listen, err := compileWorkflowSubscriptions(
		document,
		input.Listen,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowMachine{}, err
	}
	if len(listen) != len(input.Listen) {
		return workflowsessionRuntime.WorkflowMachine{}, errors.New(
			"workflow machine listener compilation was incomplete",
		)
	}

	state, err := compileWorkflowRepeatState(
		document,
		input.State,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowMachine{}, err
	}

	names := make([]string, 0, len(input.States))
	for name := range input.States {
		names = append(names, name)
	}
	sort.Strings(names)

	output := workflowsessionRuntime.WorkflowMachine{
		Initial: input.Initial,
		State:   state,
		Listen:  listen,
		States:  make([]workflowsessionRuntime.WorkflowMachineState, 0, len(names)),
	}
	for _, name := range names {
		source := input.States[name]
		value, valueErr := compileWorkflowMachineState(
			document,
			name,
			source,
		)
		if valueErr != nil {
			return workflowsessionRuntime.WorkflowMachine{}, valueErr
		}
		output.States = append(output.States, value)
	}
	return output, nil
}

func compileWorkflowMachineState(
	document workflowv1.WorkflowDocument,
	name string,
	input workflowv1.MachineState,
) (workflowsessionRuntime.WorkflowMachineState, error) {
	output := workflowsessionRuntime.WorkflowMachineState{
		Name:  name,
		Final: input.Final,
	}
	if input.Entry != nil {
		value, err := compileWorkflowBlock(document, *input.Entry)
		if err != nil {
			return workflowsessionRuntime.WorkflowMachineState{}, err
		}
		output.Entry = &value
	}
	if input.Exit != nil {
		value, err := compileWorkflowBlock(document, *input.Exit)
		if err != nil {
			return workflowsessionRuntime.WorkflowMachineState{}, err
		}
		output.Exit = &value
	}
	if !input.Final && len(input.Output) != 0 {
		return workflowsessionRuntime.WorkflowMachineState{}, fmt.Errorf(
			"non-final workflow machine state %q has an output",
			name,
		)
	}
	if len(input.Output) != 0 {
		value, err := compileWorkflowValue(input.Output)
		if err != nil {
			return workflowsessionRuntime.WorkflowMachineState{}, err
		}
		output.Output = &value
	}
	output.Transitions = make(
		[]workflowsessionRuntime.WorkflowMachineTransition,
		0,
		len(input.Transitions),
	)
	for index := range input.Transitions {
		transition, err := compileWorkflowMachineTransition(
			document,
			input.Transitions[index],
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowMachineState{}, fmt.Errorf(
				"transition %d: %w",
				index,
				err,
			)
		}
		output.Transitions = append(output.Transitions, transition)
	}
	return output, nil
}

func compileWorkflowMachineTransition(
	document workflowv1.WorkflowDocument,
	input workflowv1.Transition,
) (workflowsessionRuntime.WorkflowMachineTransition, error) {
	output := workflowsessionRuntime.WorkflowMachineTransition{
		Event: input.Event,
		To:    input.To,
	}
	if input.After != "" {
		value, err := workflowsessionRuntime.ParseWorkflowDuration(
			input.After,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowMachineTransition{}, err
		}
		output.After = value
	}
	if len(input.When) != 0 {
		value, err := compileWorkflowValue(input.When)
		if err != nil {
			return workflowsessionRuntime.WorkflowMachineTransition{}, err
		}
		output.When = &value
	}
	if input.Do != nil {
		value, err := compileWorkflowBlock(document, *input.Do)
		if err != nil {
			return workflowsessionRuntime.WorkflowMachineTransition{}, err
		}
		output.Do = &value
	}
	return output, nil
}
