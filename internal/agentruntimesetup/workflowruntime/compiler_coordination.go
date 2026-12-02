package workflowruntime

import (
	"fmt"
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

const defaultRetryBackoffInitial = workflowsessionRuntime.WorkflowDuration("PT1S")

func compileWorkflowEvents(
	document workflowv1.WorkflowDocument,
) ([]workflowsessionRuntime.WorkflowEventContract, error) {
	names := make([]string, 0, len(document.Events))
	for name := range document.Events {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make([]workflowsessionRuntime.WorkflowEventContract, 0, len(names))
	for _, name := range names {
		value := document.Events[name]
		schema, err := compileWorkflowSchema(document, value.Schema)
		if err != nil {
			return nil, err
		}
		correlation, err := compileWorkflowSchema(
			document,
			value.CorrelationSchema,
		)
		if err != nil {
			return nil, err
		}
		output = append(output, workflowsessionRuntime.WorkflowEventContract{
			Name:              name,
			Source:            value.Source,
			Schema:            schema,
			CorrelationSchema: correlation,
		})
	}
	return output, nil
}

func compileWorkflowChannels(
	document workflowv1.WorkflowDocument,
) ([]workflowsessionRuntime.WorkflowChannel, error) {
	names := make([]string, 0, len(document.Channels))
	for name := range document.Channels {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make([]workflowsessionRuntime.WorkflowChannel, 0, len(names))
	for _, name := range names {
		value := document.Channels[name]
		schema, err := compileWorkflowSchema(document, value.Schema)
		if err != nil {
			return nil, err
		}
		channel := workflowsessionRuntime.WorkflowChannel{
			Name:    name,
			Schema:  schema,
			Readers: append([]string(nil), value.Readers...),
			Writers: append([]string(nil), value.Writers...),
		}
		if value.MaxMessages != nil {
			channel.MaxMessages = *value.MaxMessages
		}
		if value.MaxBytes != nil {
			channel.MaxBytes = *value.MaxBytes
		}
		output = append(output, channel)
	}
	return output, nil
}

func compileWorkflowSubscriptions(
	document workflowv1.WorkflowDocument,
	values map[string]workflowv1.Subscription,
) ([]workflowsessionRuntime.WorkflowSubscription, error) {
	names := make([]string, 0, len(values))
	for name := range values {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make([]workflowsessionRuntime.WorkflowSubscription, 0, len(names))
	for _, name := range names {
		value := values[name]
		if _, found := document.Events[value.Event]; !found {
			return nil, fmt.Errorf(
				"workflow subscription %q references unknown event %q",
				name,
				value.Event,
			)
		}

		subscription := workflowsessionRuntime.WorkflowSubscription{
			Name:  name,
			Event: value.Event,
		}
		if len(value.Correlation) != 0 {
			correlation, err := compileWorkflowValue(value.Correlation)
			if err != nil {
				return nil, err
			}
			subscription.Correlation = &correlation
		}
		if len(value.Filter) != 0 {
			filter, err := compileWorkflowValue(value.Filter)
			if err != nil {
				return nil, err
			}
			subscription.Filter = &filter
		}
		if value.Retention != "" {
			retention, err := workflowsessionRuntime.ParseWorkflowDuration(
				value.Retention,
			)
			if err != nil {
				return nil, err
			}
			subscription.Retention = retention
		}
		if value.Capacity != nil {
			subscription.Capacity = *value.Capacity
		}
		if value.MaxBytes != nil {
			subscription.MaxBytes = *value.MaxBytes
		}
		output = append(output, subscription)
	}
	return output, nil
}

func compileWorkflowEmit(
	input workflowv1.Emit,
) (workflowsessionRuntime.WorkflowEmit, error) {
	data, err := compileWorkflowValue(input.Data)
	if err != nil {
		return workflowsessionRuntime.WorkflowEmit{}, err
	}
	output := workflowsessionRuntime.WorkflowEmit{
		Destination: workflowsessionRuntime.EmitDestination{
			Channel: input.To.Channel,
			Event:   input.To.Event,
		},
		Kind: input.Kind,
		Data: data,
	}
	if len(input.Correlation) != 0 {
		value, err := compileWorkflowValue(input.Correlation)
		if err != nil {
			return workflowsessionRuntime.WorkflowEmit{}, err
		}
		output.Correlation = &value
	}
	if len(input.DeduplicationKey) != 0 {
		value, err := compileWorkflowValue(input.DeduplicationKey)
		if err != nil {
			return workflowsessionRuntime.WorkflowEmit{}, err
		}
		output.DeduplicationKey = &value
	}
	return output, nil
}

func compileWorkflowRetry(
	document workflowv1.WorkflowDocument,
	input workflowv1.Retry,
) (workflowsessionRuntime.RetryPolicy, error) {
	output := workflowsessionRuntime.RetryPolicy{
		MaxAttempts: input.MaxAttempts,
	}
	if input.Match != nil {
		output.Match.Codes = append([]string(nil), input.Match.Codes...)
		output.Match.Retryable = input.Match.Retryable
		for _, category := range input.Match.Categories {
			value, err := compileWorkflowErrorCategory(category)
			if err != nil {
				return workflowsessionRuntime.RetryPolicy{}, err
			}
			output.Match.Categories = append(output.Match.Categories, value)
		}
		if len(input.Match.Schema) != 0 {
			schema, err := compileWorkflowSchema(
				document,
				input.Match.Schema,
			)
			if err != nil {
				return workflowsessionRuntime.RetryPolicy{}, err
			}
			output.Match.Schema = schema
		}
	}
	if input.Match != nil {
		for _, effect := range input.Match.EffectStates {
			value, err := compileWorkflowEffectState(effect)
			if err != nil {
				return workflowsessionRuntime.RetryPolicy{}, err
			}
			output.Match.EffectStates = append(
				output.Match.EffectStates,
				value,
			)
		}
	}
	if input.Backoff != nil {
		initial, err := workflowsessionRuntime.ParseWorkflowDuration(input.Backoff.Initial)
		if err != nil {
			return workflowsessionRuntime.RetryPolicy{}, err
		}
		output.Backoff.Initial = initial
		if input.Backoff.Maximum != "" {
			maximum, err := workflowsessionRuntime.ParseWorkflowDuration(input.Backoff.Maximum)
			if err != nil {
				return workflowsessionRuntime.RetryPolicy{}, err
			}
			output.Backoff.Maximum = maximum
		}
		if input.Backoff.Multiplier != nil {
			output.Backoff.Multiplier = *input.Backoff.Multiplier
		}
		if input.Backoff.Jitter != nil {
			output.Backoff.Jitter = *input.Backoff.Jitter
		}
	} else if input.MaxAttempts > 1 {
		output.Backoff.Initial = defaultRetryBackoffInitial
	}
	if input.PerAttemptTimeout != "" {
		value, err := workflowsessionRuntime.ParseWorkflowDuration(
			input.PerAttemptTimeout,
		)
		if err != nil {
			return workflowsessionRuntime.RetryPolicy{}, err
		}
		output.PerAttemptTimeout = value
	}
	return output, nil
}

func compileWorkflowErrorCategory(
	value string,
) (workflowsessionRuntime.ErrorCategory, error) {
	category := workflowsessionRuntime.ErrorCategory(value)
	switch category {
	case workflowsessionRuntime.ErrorCategoryValidation,
		workflowsessionRuntime.ErrorCategoryRouting,
		workflowsessionRuntime.ErrorCategoryExecution,
		workflowsessionRuntime.ErrorCategoryTransient,
		workflowsessionRuntime.ErrorCategoryTimeout,
		workflowsessionRuntime.ErrorCategoryAuthorization,
		workflowsessionRuntime.ErrorCategoryLimit,
		workflowsessionRuntime.ErrorCategoryCancellation,
		workflowsessionRuntime.ErrorCategoryUncertainty:
		return category, nil
	default:
		return "", fmt.Errorf("unsupported workflow retry error category %q", value)
	}
}
