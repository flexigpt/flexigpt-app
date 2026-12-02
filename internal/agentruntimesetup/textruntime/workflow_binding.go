package textruntime

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workbinding"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/llmtoolsutil"
	"github.com/flexigpt/llmtools-go/texttool"
)

const (
	ApplyUnifiedDiffActivityID      = "flexigpt.text.apply-unified-diff"
	ApplyUnifiedDiffActivityVersion = "1"

	applyUnifiedDiffBindingVersion     = "text-apply-unified-diff/v1"
	applyUnifiedDiffBindingFingerprint = "flexigpt.text.apply-unified-diff"
	applyUnifiedDiffReceiptSystem      = "flexigpt.text.apply-unified-diff"
	applyUnifiedDiffUncertainCode      = "apply_unified_diff_uncertain"
	applyUnifiedDiffMissingOutputCode  = "apply_unified_diff_missing_output"
)

type applyUnifiedDiffActivityBinding struct{}

type boundApplyUnifiedDiff struct {
	Input texttool.ApplyUnifiedDiffArgs
}

// ApplyUnifiedDiffActivityBinding returns the text-domain Workflow binding.
// Workflow composition registers it, but does not own diff behavior.
func ApplyUnifiedDiffActivityBinding() workbinding.Binding {
	return applyUnifiedDiffActivityBinding{}
}

func (applyUnifiedDiffActivityBinding) ID() string {
	return ApplyUnifiedDiffActivityID
}

func (applyUnifiedDiffActivityBinding) Version() string {
	return ApplyUnifiedDiffActivityVersion
}

func (applyUnifiedDiffActivityBinding) Effect() workflowsessionRuntime.EffectContract {
	return workflowsessionRuntime.EffectContract{
		Kind: workflowsessionRuntime.EffectKindNonIdempotent,
	}
}

func (applyUnifiedDiffActivityBinding) WorkflowPortCapabilities() workbinding.PortCapabilities {
	return workbinding.PortCapabilities{
		Context:          false,
		InputPorts:       false,
		FinalOutputPorts: true,
		OutputStream:     false,
	}
}

func (applyUnifiedDiffActivityBinding) Bind(
	_ context.Context,
	request workbinding.Request,
) (workbinding.BindResult, error) {
	input, err := jsonutil.DecodeCanonicalValue[texttool.ApplyUnifiedDiffArgs](request.Input)
	if err != nil {
		return workbinding.BindResult{}, errors.New(
			"apply unified diff input is invalid",
		)
	}

	return workbinding.BindResult{
		SemanticBinding: workflowsessionRuntime.SemanticBinding{
			Version:           applyUnifiedDiffBindingVersion,
			TargetFingerprint: applyUnifiedDiffBindingFingerprint,
			BoundAt:           time.Now().UTC(),
		},
		Private: boundApplyUnifiedDiff{Input: input},
	}, nil
}

func (applyUnifiedDiffActivityBinding) Execute(
	ctx context.Context,
	_ workbinding.Request,
	private any,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	bound, found := private.(boundApplyUnifiedDiff)
	if !found {
		return uncertainDiffFailure(
			applyUnifiedDiffUncertainCode,
			errors.New("apply unified diff binding state is unavailable"),
			nil,
		), nil
	}

	result, err := llmtoolsutil.ApplyUnifiedDiff(ctx, bound.Input)
	if err != nil {
		var output *workflowsessionRuntime.WorkItemOutput
		if result != nil {
			output = &workflowsessionRuntime.WorkItemOutput{
				Value: jsonutil.MustCanonicalValue(*result),
			}
		}
		return uncertainDiffFailure(
			applyUnifiedDiffUncertainCode,
			err,
			output,
		), nil
	}
	if result == nil {
		return uncertainDiffFailure(
			applyUnifiedDiffMissingOutputCode,
			errors.New("apply unified diff returned no output"),
			nil,
		), nil
	}

	return workflowsessionRuntime.WorkExecutionResult{
		Output: &workflowsessionRuntime.WorkItemOutput{
			Value: jsonutil.MustCanonicalValue(*result),
			Receipt: &workflowsessionRuntime.ExternalReceipt{
				System:      applyUnifiedDiffReceiptSystem,
				Reference:   ApplyUnifiedDiffActivityID,
				ConfirmedAt: time.Now().UTC(),
			},
		},
		Confirmed: true,
	}, nil
}

func (applyUnifiedDiffActivityBinding) ResolveWait(
	_ context.Context,
	_ workbinding.WaitRequest,
	_ any,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
		"apply unified diff does not expose waits",
	)
}

func uncertainDiffFailure(
	code string,
	cause error,
	output *workflowsessionRuntime.WorkItemOutput,
) workflowsessionRuntime.WorkExecutionResult {
	message := "binding execution failed"
	if cause != nil && strings.TrimSpace(cause.Error()) != "" {
		message = strings.ToLower(cause.Error())
	}

	return workflowsessionRuntime.WorkExecutionResult{
		Output: output,
		Error: &workflowsessionRuntime.SanitizedError{
			Code:     code,
			Category: workflowsessionRuntime.ErrorCategoryUncertainty,
			Message:  message,
		},
		Confirmed: false,
	}
}
