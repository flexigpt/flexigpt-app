package attachmentruntime

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workbinding"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	NormalizeURLServiceID      = "flexigpt.url.normalize"
	NormalizeURLServiceVersion = "1"

	normalizeURLBindingVersion     = "attachment-url-normalize/v1"
	normalizeURLBindingFingerprint = "flexigpt.url.normalize"
	normalizeURLReceiptSystem      = "flexigpt.url.normalize"
	normalizeURLUnavailableCode    = "url_normalization_failed"
)

type normalizeURLInput struct {
	URL string `json:"url"`
}

type normalizeURLServiceBinding struct{}

type boundNormalizeURL struct {
	Input normalizeURLInput
}

// NormalizeURLServiceBinding returns the attachment-domain Workflow binding.
// Workflow composition registers it, but does not implement URL parsing.
func NormalizeURLServiceBinding() workbinding.Binding {
	return normalizeURLServiceBinding{}
}

func (normalizeURLServiceBinding) ID() string {
	return NormalizeURLServiceID
}

func (normalizeURLServiceBinding) Version() string {
	return NormalizeURLServiceVersion
}

func (normalizeURLServiceBinding) Effect() workflowsessionRuntime.EffectContract {
	return workflowsessionRuntime.EffectContract{
		Kind: workflowsessionRuntime.EffectKindRead,
	}
}

func (normalizeURLServiceBinding) WorkflowPortCapabilities() workbinding.PortCapabilities {
	return workbinding.PortCapabilities{
		Context:          false,
		InputPorts:       false,
		FinalOutputPorts: true,
		OutputStream:     false,
	}
}

func (normalizeURLServiceBinding) Bind(
	_ context.Context,
	request workbinding.Request,
) (workbinding.BindResult, error) {
	input, err := decodeNormalizeURLInput(request.Input)
	if err != nil {
		return workbinding.BindResult{}, err
	}

	return workbinding.BindResult{
		SemanticBinding: workflowsessionRuntime.SemanticBinding{
			Version:           normalizeURLBindingVersion,
			TargetFingerprint: normalizeURLBindingFingerprint,
			BoundAt:           time.Now().UTC(),
		},
		Private: boundNormalizeURL{Input: input},
	}, nil
}

func (normalizeURLServiceBinding) Execute(
	ctx context.Context,
	_ workbinding.Request,
	private any,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	bound, found := private.(boundNormalizeURL)
	if !found {
		return normalizeURLFailure(
			errors.New("url normalization binding state is unavailable"),
		), nil
	}

	result, err := NormalizeURL(ctx, bound.Input.URL)
	if err != nil {
		return normalizeURLFailure(err), nil
	}

	return workflowsessionRuntime.WorkExecutionResult{
		Output: &workflowsessionRuntime.WorkItemOutput{
			Value: jsonutil.MustCanonicalValue(result),
			Receipt: &workflowsessionRuntime.ExternalReceipt{
				System:      normalizeURLReceiptSystem,
				Reference:   result.Normalized,
				ConfirmedAt: time.Now().UTC(),
			},
		},
		Confirmed: true,
	}, nil
}

func (normalizeURLServiceBinding) ResolveWait(
	_ context.Context,
	_ workbinding.WaitRequest,
	_ any,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
		"url normalization does not expose waits",
	)
}

func decodeNormalizeURLInput(
	value jsonutil.CanonicalValue,
) (normalizeURLInput, error) {
	input, err := jsonutil.DecodeCanonicalValue[normalizeURLInput](
		value,
	)
	if err != nil || strings.TrimSpace(input.URL) == "" {
		return normalizeURLInput{}, errors.New(
			"url normalization input is invalid",
		)
	}
	return input, nil
}

func normalizeURLFailure(
	cause error,
) workflowsessionRuntime.WorkExecutionResult {
	message := "binding execution failed"
	if cause != nil && strings.TrimSpace(cause.Error()) != "" {
		message = strings.ToLower(cause.Error())
	}

	return workflowsessionRuntime.WorkExecutionResult{
		Error: &workflowsessionRuntime.SanitizedError{
			Code:     normalizeURLUnavailableCode,
			Category: workflowsessionRuntime.ErrorCategoryExecution,
			Message:  message,
		},
		Confirmed: true,
	}
}
