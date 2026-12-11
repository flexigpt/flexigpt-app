package workflowruntime

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

var ErrUnsupportedOperation = errors.New(
	"workflow operation is unsupported by the typed runtime",
)

const (
	sourceEffectKindRead          = "read"
	sourceEffectKindIdempotent    = "idempotent"
	sourceEffectKindKeyed         = "keyed"
	sourceEffectKindNonIdempotent = "non-idempotent"
	directiveExprKey              = "$expr"
	directiveLiteralKey           = "$literal"
)

// UnsupportedOperationError is returned only during Workflow admission. It
// prevents a syntactically valid declaration from being accepted and later
// ignored or changed by Session Runtime.
type UnsupportedOperationError struct {
	Path      string
	Operation string
}

func (e *UnsupportedOperationError) Error() string {
	if e == nil {
		return ErrUnsupportedOperation.Error()
	}
	return fmt.Sprintf("%s: %s", ErrUnsupportedOperation, e.Operation+" at "+e.Path)
}

func (*UnsupportedOperationError) Unwrap() error {
	return ErrUnsupportedOperation
}

func compileWorkflowProgram(
	document workflowv1.WorkflowDocument,
	inventory workflowAPI.Inventory,
	input jsonutil.CanonicalValue,
) (workflowsessionRuntime.WorkflowProgram, error) {
	return compileWorkflowProgramWithInput(
		document,
		inventory,
		input,
		true,
	)
}

func compileWorkflowProgramTemplate(
	document workflowv1.WorkflowDocument,
	inventory workflowAPI.Inventory,
) (workflowsessionRuntime.WorkflowProgram, error) {
	return compileWorkflowProgramWithInput(
		document,
		inventory,
		nil,
		false,
	)
}

func compileWorkflowProgramWithInput(
	document workflowv1.WorkflowDocument,
	inventory workflowAPI.Inventory,
	input jsonutil.CanonicalValue,
	inputBound bool,
) (workflowsessionRuntime.WorkflowProgram, error) {
	resources, err := compileWorkflowResources(document)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	attachments := compileWorkflowAttachmentDestinations(document)
	ports, err := compileWorkflowPorts(document)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	limits, err := compileWorkflowOptionalExecutionBudget(document.Limits)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	events, err := compileWorkflowEvents(document)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	channels, targetSets, err := compileWorkflowChannelsAndTargetSets(document)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	triggers, err := compileWorkflowTriggers(document)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	inputSchema, err := compileWorkflowSchema(document, document.InputSchema)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	outputSchema, err := compileWorkflowSchema(
		document,
		document.OutputSchema,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}
	root, err := compileWorkflowBlock(document, document.Block)
	if err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}

	output := workflowsessionRuntime.WorkflowProgram{
		Version:      workflowsessionRuntime.WorkflowInterpreterVersion,
		InputSchema:  inputSchema,
		OutputSchema: outputSchema,
		Input:        input,
		InputBound:   inputBound,
		ResultMedia:  compileWorkflowResultMedia(document),
		Root:         root,
		Targets:      make(map[string]workflowsessionRuntime.WorkflowTarget),
		TargetSets:   targetSets,
		Events:       events,
		Resources:    resources,
		Channels:     channels,
		Attachments:  attachments,
		Ports:        ports,
		Triggers:     triggers,
	}
	if limits != nil {
		output.Limits = *limits
	}
	if err := attachWorkflowDeclarationPaths(
		&output,
		inventory,
	); err != nil {
		return workflowsessionRuntime.WorkflowProgram{}, err
	}

	// Source validity belongs to Workflow contract admission. The lowerer
	// constructs runtime-neutral descriptors from admitted facts and does not
	// re-run declaration grammar, CEL scope, relationship, or interface
	// validation.
	return output, nil
}

func unsupportedWorkflowOperation(path, operation string) error {
	return &UnsupportedOperationError{
		Path:      path,
		Operation: operation,
	}
}

func compileWorkflowBlock(
	document workflowv1.WorkflowDocument,
	block workflowv1.Block,
) (workflowsessionRuntime.WorkflowBlock, error) {
	output, err := compileWorkflowBlockCore(document, block)
	if err != nil {
		return workflowsessionRuntime.WorkflowBlock{}, err
	}
	output.Listen, err = compileWorkflowSubscriptions(document, block.Listen)
	if err != nil {
		return workflowsessionRuntime.WorkflowBlock{}, err
	}
	output.Catch, err = compileWorkflowCatchHandlers(
		document,
		block.Catch,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowBlock{}, err
	}
	if block.Finally != nil {
		finallyBlock, finallyErr := compileWorkflowBlock(
			document,
			*block.Finally,
		)
		if finallyErr != nil {
			return workflowsessionRuntime.WorkflowBlock{}, finallyErr
		}
		output.Finally = &finallyBlock
	}
	return output, nil
}

func compileWorkflowBlockCore(
	document workflowv1.WorkflowDocument,
	block workflowv1.Block,
) (workflowsessionRuntime.WorkflowBlock, error) {
	output, err := compileWorkflowValue(block.Output)
	if err != nil {
		return workflowsessionRuntime.WorkflowBlock{}, err
	}

	result := workflowsessionRuntime.WorkflowBlock{
		Steps:  make([]workflowsessionRuntime.WorkflowStep, 0, len(block.Steps)),
		Output: output,
	}
	if block.State != nil {
		schema, err := compileWorkflowSchema(
			document,
			block.State.Schema,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowBlock{}, err
		}
		initial, err := compileWorkflowValue(block.State.Initial)
		if err != nil {
			return workflowsessionRuntime.WorkflowBlock{}, err
		}
		result.State = &workflowsessionRuntime.WorkflowStateSpec{
			Schema:  schema,
			Initial: initial,
		}
	}

	for index := range block.Steps {
		step, err := compileWorkflowStep(document, block.Steps[index])
		if err != nil {
			return workflowsessionRuntime.WorkflowBlock{}, fmt.Errorf(
				"compile workflow step %q: %w",
				block.Steps[index].ID,
				err,
			)
		}
		result.Steps = append(result.Steps, step)
	}
	return result, nil
}

func compileWorkflowStep(
	document workflowv1.WorkflowDocument,
	input workflowv1.Step,
) (workflowsessionRuntime.WorkflowStep, error) {
	output := workflowsessionRuntime.WorkflowStep{ID: input.ID}
	limits, err := compileWorkflowOptionalExecutionBudget(input.Limits)
	if err != nil {
		return workflowsessionRuntime.WorkflowStep{}, err
	}
	output.Limits = limits
	if input.Timeout != "" {
		timeout, err := workflowsessionRuntime.ParseWorkflowDuration(input.Timeout)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Timeout = timeout
	}
	if len(input.When) != 0 {
		when, err := compileWorkflowValue(input.When)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.When = &when
	}
	if len(input.OutputSchema) != 0 {
		schema, err := compileWorkflowSchema(
			document,
			input.OutputSchema,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.OutputSchema = schema
	}
	if input.Retry != nil {
		retry, err := compileWorkflowRetry(document, *input.Retry)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Retry = &retry
	}
	if input.Effect != nil {
		effect, err := compileWorkflowStepEffect(
			document,
			*input.Effect,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Effect = &effect
	}
	claims, err := compileWorkflowResourceClaims(input.Claims)
	if err != nil {
		return workflowsessionRuntime.WorkflowStep{}, err
	}
	output.Claims = claims

	switch {
	case input.Call != nil:
		call, err := compileWorkflowCall(document, *input.Call)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Call = &call

	case input.Transform != nil:
		value, err := compileWorkflowValue(input.Transform.Value)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		transform := workflowsessionRuntime.WorkflowTransform{
			Value: value,
		}
		if len(input.Transform.OutputSchema) != 0 {
			schema, err := compileWorkflowSchema(
				document,
				input.Transform.OutputSchema,
			)
			if err != nil {
				return workflowsessionRuntime.WorkflowStep{}, err
			}
			transform.OutputSchema = schema
		}
		output.Transform = &transform

	case input.Set != nil:
		values := make(
			[]workflowsessionRuntime.WorkflowValuePair,
			0,
			len(input.Set.Values),
		)
		keys := make([]string, 0, len(input.Set.Values))
		for key := range input.Set.Values {
			keys = append(keys, key)
		}
		sort.Strings(keys)

		for _, key := range keys {
			value, err := compileWorkflowValue(input.Set.Values[key])
			if err != nil {
				return workflowsessionRuntime.WorkflowStep{}, err
			}
			values = append(values, workflowsessionRuntime.WorkflowValuePair{
				Key:   key,
				Value: value,
			})
		}
		output.Set = &workflowsessionRuntime.WorkflowSet{
			Values: values,
			Remove: append([]string(nil), input.Set.Remove...),
		}

	case input.Scope != nil,
		input.Choose != nil,
		input.Parallel != nil,
		input.Foreach != nil,
		input.Repeat != nil,
		input.Machine != nil,
		input.Break != nil,
		input.Continue != nil:
		if err := compileWorkflowStructuredOperation(
			document,
			input,
			&output,
		); err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}

	case input.Return != nil:
		value, err := compileWorkflowValue(input.Return.Value)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Return = &workflowsessionRuntime.WorkflowReturn{
			To:    workflowsessionRuntime.WorkflowReturnDestination(input.Return.To),
			Value: value,
		}

	case input.Fail != nil:
		message, err := compileWorkflowValue(input.Fail.Message)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Fail = &workflowsessionRuntime.WorkflowFail{
			Code:     input.Fail.Code,
			Category: workflowsessionRuntime.ErrorCategory(input.Fail.Category),
			Message:  message,
		}
		if input.Fail.Retryable != nil {
			output.Fail.Retryable = *input.Fail.Retryable
		}
		if len(input.Fail.Details) != 0 {
			details, err := compileWorkflowValue(input.Fail.Details)
			if err != nil {
				return workflowsessionRuntime.WorkflowStep{}, err
			}
			output.Fail.Details = &details
		}
	case input.Wait != nil:
		wait, err := compileWorkflowWait(document, *input.Wait)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Wait = &wait

	case input.Emit != nil:
		emit, err := compileWorkflowEmit(*input.Emit)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Emit = &emit

	case input.Cancel != nil:
		handle, err := compileWorkflowValue(input.Cancel.Handle)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		cancel := workflowsessionRuntime.WorkflowCancel{
			Handle: handle,
		}
		if len(input.Cancel.Reason) != 0 {
			reason, reasonErr := compileWorkflowValue(input.Cancel.Reason)
			if reasonErr != nil {
				return workflowsessionRuntime.WorkflowStep{}, reasonErr
			}
			cancel.Reason = &reason
		}
		output.Cancel = &cancel

	case input.Saga != nil:
		saga, err := compileWorkflowSaga(document, *input.Saga)
		if err != nil {
			return workflowsessionRuntime.WorkflowStep{}, err
		}
		output.Saga = &saga

	default:
		return workflowsessionRuntime.WorkflowStep{}, unsupportedWorkflowOperation(
			"steps/"+input.ID,
			"unknown operation",
		)
	}

	return output, nil
}

func compileWorkflowCall(
	document workflowv1.WorkflowDocument,
	input workflowv1.Call,
) (workflowsessionRuntime.WorkflowCall, error) {
	mode := workflowsessionRuntime.WorkflowCallModeInvoke
	if input.Mode != "" {
		mode = workflowsessionRuntime.WorkflowCallMode(input.Mode)
	}
	switch mode {
	case workflowsessionRuntime.WorkflowCallModeInvoke,
		workflowsessionRuntime.WorkflowCallModeStart,
		workflowsessionRuntime.WorkflowCallModeHandoff:
	default:
		return workflowsessionRuntime.WorkflowCall{}, unsupportedWorkflowOperation(
			"call",
			"unknown call mode",
		)
	}

	lifetime := workflowsessionRuntime.WorkflowChildLifetime("")
	if input.Lifetime != "" {
		lifetime = workflowsessionRuntime.WorkflowChildLifetime(input.Lifetime)
	}
	if mode != workflowsessionRuntime.WorkflowCallModeStart &&
		mode != workflowsessionRuntime.WorkflowCallModeHandoff &&
		lifetime != "" {
		return workflowsessionRuntime.WorkflowCall{}, unsupportedWorkflowOperation(
			"call",
			"lifetime outside start mode",
		)
	}
	target, err := compileWorkflowValue(input.Target)
	if err != nil {
		return workflowsessionRuntime.WorkflowCall{}, err
	}
	callInput, err := compileWorkflowValue(input.Input)
	if err != nil {
		return workflowsessionRuntime.WorkflowCall{}, err
	}
	contextValue, err := compileWorkflowValueObject(input.Context)
	if err != nil {
		return workflowsessionRuntime.WorkflowCall{}, err
	}

	contract, err := compileWorkflowCallableInterface(
		document,
		input.Interface,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowCall{}, err
	}
	ports, err := compileWorkflowPortBindings(input.Ports)
	if err != nil {
		return workflowsessionRuntime.WorkflowCall{}, err
	}
	output := workflowsessionRuntime.WorkflowCall{
		Target:       target,
		Input:        callInput,
		Context:      contextValue,
		Ports:        ports,
		Contract:     contract,
		Mode:         mode,
		Lifetime:     lifetime,
		OnCompletion: workflowsessionRuntime.WorkflowHandoffCompletionPolicy(input.OnCompletion),
	}
	if len(input.Conversation) != 0 {
		conversation, err := compileWorkflowValue(input.Conversation)
		if err != nil {
			return workflowsessionRuntime.WorkflowCall{}, err
		}
		output.Conversation = &conversation
	}
	if input.Ownership != nil {
		ownership, err := compileWorkflowChildOwnership(*input.Ownership)
		if err != nil {
			return workflowsessionRuntime.WorkflowCall{}, err
		}
		output.Ownership = &ownership
	}
	if input.Allowed == "" {
		return output, nil
	}

	set, found := document.TargetSets[input.Allowed]
	if !found {
		return workflowsessionRuntime.WorkflowCall{}, fmt.Errorf(
			"workflow target set %q is unavailable",
			input.Allowed,
		)
	}
	if len(set.Members) == 0 && set.Resolved == nil {
		return workflowsessionRuntime.WorkflowCall{}, errors.New("workflow target set has no members")
	}
	if set.Resolved == nil {
		output.AllowedTargets = append([]string(nil), set.Members...)
	} else {
		output.AllowedTargetSet = input.Allowed
	}
	interfaceValue := set.Interface
	if set.Resolved != nil {
		interfaceValue = &set.Resolved.Interface
	}
	output.SetContract, err = compileWorkflowCallableInterface(document, interfaceValue)
	if err != nil {
		return workflowsessionRuntime.WorkflowCall{}, err
	}
	return output, nil
}

func compileWorkflowCallableInterface(
	document workflowv1.WorkflowDocument,
	input *workflowv1.CallableInterface,
) (*workflowsessionRuntime.WorkflowCallableInterface, error) {
	if input == nil {
		return nil, nil
	}

	inputSchema, err := compileWorkflowSchema(document, input.InputSchema)
	if err != nil {
		return nil, err
	}
	outputSchema, err := compileWorkflowSchema(document, input.OutputSchema)
	if err != nil {
		return nil, err
	}
	errorSchema, err := compileWorkflowSchema(document, input.ErrorSchema)
	if err != nil {
		return nil, err
	}
	receiptSchema, err := compileWorkflowSchema(document, input.ReceiptSchema)
	if err != nil {
		return nil, err
	}
	if len(inputSchema) == 0 || len(outputSchema) == 0 {
		return nil, errors.New("workflow callable interface schemas are incomplete")
	}
	contextRequirements, err := compileWorkflowContextRequirements(
		document,
		input.Context,
	)
	if err != nil {
		return nil, err
	}
	ports, err := compileWorkflowCallablePorts(document, input.Ports)
	if err != nil {
		return nil, err
	}
	limits, err := compileWorkflowOptionalExecutionBudget(input.Limits)
	if err != nil {
		return nil, err
	}

	return &workflowsessionRuntime.WorkflowCallableInterface{
		Modes:         append([]workflowsessionRuntime.WorkflowCallMode(nil), workflowCallModes(input.Modes)...),
		InputSchema:   inputSchema,
		OutputSchema:  outputSchema,
		ErrorSchema:   errorSchema,
		ReceiptSchema: receiptSchema,
		Context:       contextRequirements,
		Ports:         ports,
		Limits:        limits,
	}, nil
}

func compileWorkflowEffect(
	input *workflowv1.EffectContract,
) (workflowsessionRuntime.EffectContract, error) {
	if input == nil {
		return workflowsessionRuntime.EffectContract{
			Kind: workflowsessionRuntime.EffectKindNonIdempotent,
		}, nil
	}
	sourceKind, err := compileWorkflowSourceEffectKind(input.Kind)
	if err != nil {
		return workflowsessionRuntime.EffectContract{}, err
	}

	output := workflowsessionRuntime.EffectContract{
		Reconcile:  input.Reconcile,
		Compensate: input.Compensate,
	}
	if sourceKind == workflowsessionRuntime.EffectKindKeyed {
		// A target capability is not an unconditional idempotence guarantee.
		// A call becomes keyed only when its captured key is delivered through
		// a target-native mechanism selected by its owning domain.
		output.Kind = workflowsessionRuntime.EffectKindNonIdempotent
	} else {
		output.Kind = sourceKind
	}
	return output, nil
}

// compileWorkflowSourceEffectKind maps declaration vocabulary to Runtime
// vocabulary. The source language deliberately retains `non-idempotent`,
// while the durable Runtime enum uses `nonIdempotent`.
func compileWorkflowSourceEffectKind(
	value string,
) (workflowsessionRuntime.EffectKind, error) {
	switch value {
	case sourceEffectKindRead:
		return workflowsessionRuntime.EffectKindRead, nil
	case sourceEffectKindIdempotent:
		return workflowsessionRuntime.EffectKindIdempotent, nil
	case sourceEffectKindKeyed:
		return workflowsessionRuntime.EffectKindKeyed, nil
	case sourceEffectKindNonIdempotent:
		return workflowsessionRuntime.EffectKindNonIdempotent, nil
	default:
		return "", unsupportedWorkflowOperation(
			"effect.kind",
			"unknown effect contract",
		)
	}
}

func compileWorkflowStepEffect(
	document workflowv1.WorkflowDocument,
	input workflowv1.Effect,
) (workflowsessionRuntime.WorkflowStepEffect, error) {
	kind, err := compileWorkflowSourceEffectKind(input.Kind)
	if err != nil {
		return workflowsessionRuntime.WorkflowStepEffect{}, err
	}
	output := workflowsessionRuntime.WorkflowStepEffect{Kind: kind}

	if len(input.Key) != 0 {
		if output.Kind != workflowsessionRuntime.EffectKindKeyed {
			return workflowsessionRuntime.WorkflowStepEffect{},
				errors.New(
					"non-keyed workflow effect cannot declare an operation key",
				)
		}
		key, err := compileWorkflowValue(input.Key)
		if err != nil {
			return workflowsessionRuntime.WorkflowStepEffect{}, err
		}
		output.Key = &key
	}
	if input.Reconcile != nil {
		block, err := compileWorkflowBlock(
			document,
			*input.Reconcile,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowStepEffect{}, err
		}
		output.Reconcile = &block
	}
	if input.Compensate != nil {
		block, err := compileWorkflowBlock(
			document,
			*input.Compensate,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowStepEffect{}, err
		}
		output.Compensate = &block
	}
	return output, nil
}

func compileWorkflowSchema(
	document workflowv1.WorkflowDocument,
	schema workflowv1.Schema,
) (jsonutil.CanonicalValue, error) {
	if len(schema) == 0 {
		return nil, nil
	}

	raw, err := document.CanonicalSchema(schema)
	if err != nil {
		return nil, err
	}
	return jsonutil.CanonicalValueFrom(raw)
}

func compileWorkflowValue(
	input workflowv1.Value,
) (workflowsessionRuntime.WorkflowValue, error) {
	if len(bytes.TrimSpace(input)) == 0 {
		return workflowsessionRuntime.WorkflowValue{
			Kind:    workflowsessionRuntime.WorkflowValueLiteral,
			Literal: jsonutil.MustCanonicalValue(nil),
		}, nil
	}

	value, err := jsonutil.DecodeJSONRawNumbers[any](
		json.RawMessage(input),
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowValue{}, err
	}

	return compileWorkflowValueNode(value)
}

func compileWorkflowValueNode(
	value any,
) (workflowsessionRuntime.WorkflowValue, error) {
	switch typed := value.(type) {
	case map[string]any:
		if expression, found := typed[directiveExprKey]; found {
			if len(typed) != 1 {
				return workflowsessionRuntime.WorkflowValue{}, errors.New(
					"workflow expression has fields other than $expr",
				)
			}
			source, ok := expression.(string)
			if !ok {
				return workflowsessionRuntime.WorkflowValue{}, errors.New(
					"workflow expression source is not a string",
				)
			}
			return workflowsessionRuntime.WorkflowValue{
				Kind:       workflowsessionRuntime.WorkflowValueExpression,
				Expression: source,
			}, nil
		}

		if literal, found := typed[directiveLiteralKey]; found {
			if len(typed) != 1 {
				return workflowsessionRuntime.WorkflowValue{}, errors.New(
					"workflow literal has fields other than $literal",
				)
			}
			raw, err := jsonutil.EncodeToJSONRaw(literal)
			if err != nil {
				return workflowsessionRuntime.WorkflowValue{}, err
			}
			value, err := jsonutil.CanonicalValueFrom(raw)
			if err != nil {
				return workflowsessionRuntime.WorkflowValue{}, err
			}
			return workflowsessionRuntime.WorkflowValue{
				Kind:    workflowsessionRuntime.WorkflowValueLiteral,
				Literal: value,
			}, nil
		}

		keys := make([]string, 0, len(typed))
		for key := range typed {
			keys = append(keys, key)
		}
		sort.Strings(keys)

		fields := make(
			[]workflowsessionRuntime.WorkflowValuePair,
			0,
			len(keys),
		)
		for _, key := range keys {
			child, err := compileWorkflowValueNode(typed[key])
			if err != nil {
				return workflowsessionRuntime.WorkflowValue{}, err
			}
			fields = append(fields, workflowsessionRuntime.WorkflowValuePair{
				Key:   key,
				Value: child,
			})
		}
		return workflowsessionRuntime.WorkflowValue{
			Kind:   workflowsessionRuntime.WorkflowValueObject,
			Object: fields,
		}, nil

	case []any:
		values := make(
			[]workflowsessionRuntime.WorkflowValue,
			len(typed),
		)
		for index := range typed {
			child, err := compileWorkflowValueNode(typed[index])
			if err != nil {
				return workflowsessionRuntime.WorkflowValue{}, err
			}
			values[index] = child
		}
		return workflowsessionRuntime.WorkflowValue{
			Kind:  workflowsessionRuntime.WorkflowValueArray,
			Array: values,
		}, nil

	default:
		raw, err := jsonutil.EncodeToJSONRaw(typed)
		if err != nil {
			return workflowsessionRuntime.WorkflowValue{}, err
		}
		literal, err := jsonutil.CanonicalValueFrom(raw)
		if err != nil {
			return workflowsessionRuntime.WorkflowValue{}, err
		}
		return workflowsessionRuntime.WorkflowValue{
			Kind:    workflowsessionRuntime.WorkflowValueLiteral,
			Literal: literal,
		}, nil
	}
}
