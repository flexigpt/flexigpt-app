package mcpruntime

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/invocation"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const toolCallDenied = "MCP Tool call was denied"

// SessionToolExecutor owns MCP Tool evaluation, approvals, authorization
// tokens, invocation, and response adaptation. Session owns only Tool-call
// state transitions and durable wait records.
type SessionToolExecutor struct {
	bridge *invocation.ToolBridge
}

func NewSessionToolExecutor(
	bridge *invocation.ToolBridge,
) (*SessionToolExecutor, error) {
	if bridge == nil {
		return nil, errors.New(
			"session MCP Tool executor requires an invocation bridge",
		)
	}

	return &SessionToolExecutor{bridge: bridge}, nil
}

// ToolBindingData creates canonical durable MCP semantic binding data from
// live discovery facts.
func ToolBindingData(
	tool mcpServer.MCPToolCapability,
) (jsonutil.CanonicalValue, error) {
	return ToolBindingDataForMapping(invocation.MappedToolBinding{
		Server:           tool.Server,
		ProviderToolName: tool.ProviderToolName,
		ChoiceID:         tool.ChoiceID,
		ToolName:         tool.ToolName,
		ToolDigest:       tool.Digest,
		ApprovalRule:     tool.ApprovalRule,
		ExecutionMode:    tool.ExecutionMode,
		AppResourceURI:   appResourceURI(tool.App),
		Visibility:       appVisibility(tool.App),
	})
}

// ToolBindingDataForMapping is shared by normal Session setup and Workflow
// source preparation. It encodes one provider-neutral BaseSession binding.
func ToolBindingDataForMapping(
	binding invocation.MappedToolBinding,
) (jsonutil.CanonicalValue, error) {
	if err := binding.Validate(); err != nil {
		return nil, err
	}
	raw, err := jsonutil.MarshalCanonicalObject(
		binding,
		1<<20,
	)
	if err != nil {
		return nil, err
	}
	return jsonutil.CanonicalValueFrom(raw)
}

func (e *SessionToolExecutor) EvaluateTool(
	ctx context.Context,
	request basesession.ToolExecutionRequest,
) (basesession.ToolEvaluation, error) {
	if len(request.Authorization) != 0 {
		return basesession.ToolEvaluation{
			Decision:      basesession.ToolEvaluationAllowed,
			Authorization: request.Authorization.Clone(),
		}, nil
	}

	binding, invokeRequest, err := decodeMCPToolRequest(request)
	if err != nil {
		return basesession.ToolEvaluation{}, err
	}

	evaluation, err := e.bridge.EvaluateMapped(
		ctx,
		binding,
		invokeRequest,
	)
	if err != nil {
		return basesession.ToolEvaluation{}, err
	}
	if evaluation == nil {
		return basesession.ToolEvaluation{}, errors.New(
			"MCP invocation bridge returned no evaluation",
		)
	}

	switch evaluation.Decision {
	case mcpServer.MCPApprovalDecisionAllowed:
		return basesession.ToolEvaluation{
			Decision: basesession.ToolEvaluationAllowed,
		}, nil

	case mcpServer.MCPApprovalDecisionDenied:
		return basesession.ToolEvaluation{
			Decision: basesession.ToolEvaluationDenied,
			Reason:   evaluation.Reason,
			Result: &basesession.ToolExecutionResult{
				HasResult: true,
				Kind:      basesession.ToolResultKindError,
				Text:      failureText(evaluation.Reason),
				Error:     evaluation.Reason,
			},
		}, nil

	case mcpServer.MCPApprovalDecisionApprovalRequired:
		if strings.TrimSpace(evaluation.ApprovalID) == "" {
			return basesession.ToolEvaluation{}, errors.New(
				"MCP invocation bridge required approval without an approval identity",
			)
		}

		summary, err := canonicalMCPValue(evaluation.Summary)
		if err != nil {
			return basesession.ToolEvaluation{}, err
		}

		var expiresAt *time.Time
		if strings.TrimSpace(evaluation.ExpiresAt) != "" {
			value, err := time.Parse(
				time.RFC3339Nano,
				evaluation.ExpiresAt,
			)
			if err != nil {
				return basesession.ToolEvaluation{}, fmt.Errorf(
					"decode MCP approval expiration: %w",
					err,
				)
			}
			value = value.UTC()
			expiresAt = &value
		}

		return basesession.ToolEvaluation{
			Decision: basesession.ToolEvaluationWait,
			Reason:   evaluation.Reason,
			Wait: &basesession.ToolWaitSpec{
				Kind:    basesession.WaitKindApproval,
				Summary: summary,
				AllowedResolutions: []basesession.WaitResolution{
					basesession.WaitResolutionApproveOnce,
					basesession.WaitResolutionApproveAlways,
					basesession.WaitResolutionDenyOnce,
					basesession.WaitResolutionDenyAlways,
				},
				ExpiresAt:         expiresAt,
				ExecutorReference: evaluation.ApprovalID,
			},
		}, nil

	default:
		return basesession.ToolEvaluation{}, fmt.Errorf(
			"unsupported MCP approval decision %q",
			evaluation.Decision,
		)
	}
}

func (e *SessionToolExecutor) ExecuteTool(
	ctx context.Context,
	request basesession.ToolExecutionRequest,
) (basesession.ToolExecutionResult, error) {
	binding, invokeRequest, err := decodeMCPToolRequest(request)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}

	var authorization struct {
		ApprovalID string `json:"approvalID,omitempty"`
		Token      string `json:"token,omitempty"`
	}
	if len(request.Authorization) != 0 {
		authorization, err = jsonutil.DecodeCanonicalValue[struct {
			ApprovalID string `json:"approvalID,omitempty"`
			Token      string `json:"token,omitempty"`
		}](request.Authorization)
		if err != nil {
			return basesession.ToolExecutionResult{}, fmt.Errorf(
				"decode Session MCP authorization: %w",
				err,
			)
		}
	}

	invokeRequest.ApprovalID = authorization.ApprovalID
	invokeRequest.ApprovalToken = authorization.Token

	response, err := e.bridge.InvokeMapped(
		ctx,
		binding,
		invokeRequest,
	)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}
	if response == nil {
		return basesession.ToolExecutionResult{}, errors.New(
			"MCP invocation bridge returned no response",
		)
	}

	adapted, err := AdaptMCPToolOutput(
		response.Content,
		response.StructuredContent,
	)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}
	structured, err := jsonutil.CanonicalValueFrom(adapted.Structured)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}
	app, err := canonicalMCPValue(response.App)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}

	result := basesession.ToolExecutionResult{
		HasResult:  true,
		Kind:       basesession.ToolResultKindSuccess,
		Text:       adapted.Text,
		Contents:   adapted.Contents,
		Structured: structured,
		App:        app,
	}
	if response.App != nil {
		resourceURI := strings.TrimSpace(response.App.ResourceURI)
		if resourceURI == "" {
			resourceURI = binding.AppResourceURI
		}
		result.AppRoute = &basesession.AppRoute{
			ServerID:    string(binding.Server),
			ResourceURI: resourceURI,
			Binding:     request.ToolCall.Binding,
		}
	}

	if response.IsError {
		result.Kind = basesession.ToolResultKindError
		result.Error = firstNonBlank(
			adapted.Text,
			"MCP Tool returned an error result",
		)
	}

	return result, nil
}

func (e *SessionToolExecutor) ResolveToolWait(
	ctx context.Context,
	request basesession.ToolWaitResolutionRequest,
) (basesession.ToolWaitResolution, error) {
	if strings.TrimSpace(request.ExecutorReference) == "" {
		return basesession.ToolWaitResolution{}, errors.New(
			"MCP approval wait has no runtime approval reference",
		)
	}

	resolution, err := approvalResolution(request.Resolution)
	if err != nil {
		return basesession.ToolWaitResolution{}, err
	}

	result, err := e.bridge.ResolveApproval(
		ctx,
		request.ExecutorReference,
		resolution,
	)
	if err != nil {
		if errors.Is(err, mcpServer.ErrMCPInvalidRuntimeRequest) ||
			errors.Is(err, mcpServer.ErrMCPApprovalNeeded) {
			message := "MCP approval expired or is no longer valid"
			return basesession.ToolWaitResolution{
				Status: basesession.ToolWaitResolutionDenied,
				Result: &basesession.ToolExecutionResult{
					HasResult: true,
					Kind:      basesession.ToolResultKindError,
					Text:      failureText(message),
					Error:     message,
				},
			}, nil
		}
		return basesession.ToolWaitResolution{}, err
	}

	switch result.Decision {
	case mcpServer.MCPApprovalDecisionAllowed:
		authorization, err := canonicalMCPAuthorization(struct {
			ApprovalID string `json:"approvalID"`
			Token      string `json:"token"`
		}{
			ApprovalID: result.ApprovalID,
			Token:      result.Token,
		})
		if err != nil {
			return basesession.ToolWaitResolution{}, err
		}

		return basesession.ToolWaitResolution{
			Status:        basesession.ToolWaitResolutionApproved,
			Authorization: authorization,
		}, nil

	case mcpServer.MCPApprovalDecisionDenied:
		return basesession.ToolWaitResolution{
			Status: basesession.ToolWaitResolutionDenied,
			Result: &basesession.ToolExecutionResult{
				HasResult: true,
				Kind:      basesession.ToolResultKindError,
				Text:      failureText(toolCallDenied),
				Error:     toolCallDenied,
			},
		}, nil

	default:
		return basesession.ToolWaitResolution{}, fmt.Errorf(
			"unsupported MCP approval resolution decision %q",
			result.Decision,
		)
	}
}

func decodeMCPToolRequest(
	request basesession.ToolExecutionRequest,
) (
	invocation.MappedToolBinding,
	mcpServer.InvokeMCPToolRequestBody,
	error,
) {
	binding, err := jsonutil.DecodeCanonicalValue[invocation.MappedToolBinding](request.ToolCall.Binding.Data)
	if err != nil {
		return invocation.MappedToolBinding{},
			mcpServer.InvokeMCPToolRequestBody{},
			fmt.Errorf("decode MCP Session binding: %w", err)
	}
	if err := binding.Validate(); err != nil {
		return invocation.MappedToolBinding{},
			mcpServer.InvokeMCPToolRequestBody{},
			err
	}

	rawArguments := bytes.TrimSpace(request.ToolCall.Arguments)
	if len(rawArguments) == 0 {
		rawArguments = []byte(`{}`)
	}
	arguments, err := jsonutil.DecodeCanonicalValue[map[string]any](rawArguments)
	if err != nil {
		return invocation.MappedToolBinding{},
			mcpServer.InvokeMCPToolRequestBody{},
			fmt.Errorf("decode MCP Tool arguments: %w", err)
	}

	source := mcpServer.MCPInvocationSourceModel
	switch request.ToolCall.Source {
	case basesession.ToolCallSourceUser:
		source = mcpServer.MCPInvocationSourceUser
	case basesession.ToolCallSourceApp:
		source = mcpServer.MCPInvocationSourceApp
	case basesession.ToolCallSourceAutomation:
		source = mcpServer.MCPInvocationSourceAutomation
	default:
	}

	return binding, mcpServer.InvokeMCPToolRequestBody{
		Source:           source,
		ToolName:         binding.ToolName,
		ProviderToolName: binding.ProviderToolName,
		ChoiceID:         binding.ChoiceID,
		ToolDigest:       binding.ToolDigest,
		Arguments:        arguments,
		ToolUseID: firstNonBlank(
			request.ToolCall.ProviderCallID,
			string(request.ToolCall.ID),
		),
		AppInstanceID: string(request.ToolCall.AppInstanceID),
	}, nil
}

func approvalResolution(
	resolution basesession.WaitResolution,
) (mcpServer.MCPApprovalResolution, error) {
	switch resolution {
	case basesession.WaitResolutionApproveOnce:
		return mcpServer.MCPApprovalResolutionAllowOnce, nil
	case basesession.WaitResolutionApproveAlways:
		return mcpServer.MCPApprovalResolutionAllowAlways, nil
	case basesession.WaitResolutionDenyOnce:
		return mcpServer.MCPApprovalResolutionDenyOnce, nil
	case basesession.WaitResolutionDenyAlways:
		return mcpServer.MCPApprovalResolutionDenyAlways, nil
	default:
		return "", fmt.Errorf(
			"unsupported MCP approval wait resolution %q",
			resolution,
		)
	}
}

func canonicalMCPValue(value any) (jsonutil.CanonicalValue, error) {
	raw, err := jsonutil.EncodeToJSONRaw(value)
	if err != nil {
		return nil, err
	}
	return jsonutil.CanonicalValueFrom(raw)
}

func canonicalMCPAuthorization(value any) (jsonutil.CanonicalValue, error) {
	return canonicalMCPValue(value)
}

func appResourceURI(info *mcpServer.MCPToolAppInfo) string {
	if info == nil {
		return ""
	}
	return info.ResourceURI
}

func appVisibility(info *mcpServer.MCPToolAppInfo) []string {
	if info == nil {
		return nil
	}
	return append([]string(nil), info.Visibility...)
}

func firstNonBlank(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func failureText(message string) string {
	message = strings.TrimSpace(message)
	if message == "" {
		message = "MCP policy denied this Tool call."
	}

	return strings.Join([]string{
		"MCP Tool error: " + message,
		"This result completes the requested Tool call.",
		"The model may correct the request or retry the Tool.",
	}, "\n\n")
}
