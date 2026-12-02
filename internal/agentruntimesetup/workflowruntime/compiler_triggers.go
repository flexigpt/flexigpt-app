package workflowruntime

import (
	"fmt"
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowTriggers(
	document workflowv1.WorkflowDocument,
) ([]workflowsessionRuntime.WorkflowTrigger, error) {
	if len(document.Triggers) == 0 {
		return nil, nil
	}
	names := make([]string, 0, len(document.Triggers))
	for name := range document.Triggers {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make([]workflowsessionRuntime.WorkflowTrigger, 0, len(names))
	for _, name := range names {
		source := document.Triggers[name]
		if (source.Event == nil) == (source.Schedule == nil) {
			return nil, fmt.Errorf(
				"workflow trigger %q must contain exactly one trigger form",
				name,
			)
		}
		value := workflowsessionRuntime.WorkflowTrigger{Name: name}
		if source.Event != nil {
			event, err := compileWorkflowEventTrigger(*source.Event)
			if err != nil {
				return nil, fmt.Errorf(
					"workflow event trigger %q: %w",
					name,
					err,
				)
			}
			value.Event = &event
		}
		if source.Schedule != nil {
			schedule, err := compileWorkflowScheduleTrigger(*source.Schedule)
			if err != nil {
				return nil, fmt.Errorf(
					"workflow schedule trigger %q: %w",
					name,
					err,
				)
			}
			value.Schedule = &schedule
		}
		output = append(output, value)
	}
	return output, nil
}

func compileWorkflowEventTrigger(
	input workflowv1.EventTrigger,
) (workflowsessionRuntime.WorkflowEventTrigger, error) {
	value, err := compileWorkflowValue(input.Input)
	if err != nil {
		return workflowsessionRuntime.WorkflowEventTrigger{}, err
	}
	output := workflowsessionRuntime.WorkflowEventTrigger{
		Event:    input.Event,
		Input:    value,
		Behavior: workflowsessionRuntime.WorkflowTriggerBehavior(input.Behavior),
	}
	if len(input.Filter) != 0 {
		filter, filterErr := compileWorkflowValue(input.Filter)
		if filterErr != nil {
			return workflowsessionRuntime.WorkflowEventTrigger{}, filterErr
		}
		output.Filter = &filter
	}
	if len(input.InstanceKey) != 0 {
		key, keyErr := compileWorkflowValue(input.InstanceKey)
		if keyErr != nil {
			return workflowsessionRuntime.WorkflowEventTrigger{}, keyErr
		}
		output.InstanceKey = &key
	}
	return output, nil
}

func compileWorkflowScheduleTrigger(
	input workflowv1.Schedule,
) (workflowsessionRuntime.WorkflowScheduleTrigger, error) {
	value, err := compileWorkflowValue(input.Input)
	if err != nil {
		return workflowsessionRuntime.WorkflowScheduleTrigger{}, err
	}
	output := workflowsessionRuntime.WorkflowScheduleTrigger{
		Calendar: input.Calendar,
		TimeZone: input.TimeZone,
		Input:    value,
		Overlap:  workflowsessionRuntime.WorkflowTriggerOverlap(input.Overlap),
	}
	if input.Interval != "" {
		interval, intervalErr := workflowsessionRuntime.ParseWorkflowDuration(
			input.Interval,
		)
		if intervalErr != nil {
			return workflowsessionRuntime.WorkflowScheduleTrigger{}, intervalErr
		}
		output.Interval = interval
	}
	if input.Missed != nil {
		output.Missed = workflowsessionRuntime.WorkflowTriggerMissed{
			Mode: workflowsessionRuntime.WorkflowTriggerMissedMode(
				input.Missed.Mode,
			),
		}
		if input.Missed.MaxOccurrences != nil {
			output.Missed.MaxOccurrences = *input.Missed.MaxOccurrences
		}
	}
	return output, nil
}
