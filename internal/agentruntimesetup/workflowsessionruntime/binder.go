package workflowsessionruntime

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/invocation"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	"github.com/flexigpt/flexigpt-app/internal/mcppolicy"
)

type Dependencies struct {
	Artifacts  artifact.API
	Tools      *toolAPI.Service
	ToolCaller toolruntime.GoToolCaller
	MCPBridge  *invocation.ToolBridge
}

type Binder struct {
	artifacts     artifact.API
	goTools       *toolruntime.GoExecutor
	toolExecutors *toolruntime.Router
	deterministic workflowsessionRuntime.DeterministicExecutor
}

type boundBaseTool struct {
	call          basesession.ToolCall
	authorization jsonutil.CanonicalValue
}

type boundBaseToolWait struct {
	call              basesession.ToolCall
	executorReference string
}

func New(deps Dependencies) (*Binder, error) {
	if deps.Artifacts == nil {
		return nil, errors.New("workflow binder requires artifact access")
	}
	if deps.Tools == nil || deps.ToolCaller == nil {
		return nil, errors.New("workflow binder requires tool service and runtime")
	}
	if deps.MCPBridge == nil {
		return nil, errors.New("workflow binder requires an mcp bridge")
	}

	goTools, err := toolruntime.NewGoToolExecutor(
		deps.Tools,
		deps.ToolCaller,
	)
	if err != nil {
		return nil, err
	}
	mcpTools, err := mcpruntime.NewSessionToolExecutor(
		deps.MCPBridge,
	)
	if err != nil {
		return nil, err
	}
	router, err := toolruntime.NewRouter(
		map[basesession.ToolBindingKind]basesession.ToolExecutor{
			basesession.ToolBindingKindGo:  goTools,
			basesession.ToolBindingKindMCP: mcpTools,
		},
	)
	if err != nil {
		return nil, err
	}
	return &Binder{
		artifacts:     deps.Artifacts,
		goTools:       goTools,
		toolExecutors: router,
	}, nil
}

func (b *Binder) BindWork(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	if result, handled, err := b.deterministic.Bind(ctx, req); handled || err != nil {
		return result, err
	}

	switch req.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeTool:
		return b.bindBaseTool(ctx, req)
	default:
		return workflowsessionRuntime.BindResult{}, fmt.Errorf(
			"unsupported sessionv3 work item type %q",
			req.WorkItem.Type,
		)
	}
}

func (b *Binder) ExecuteWork(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
	bound workflowsessionRuntime.BoundWork,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	if result, handled, err := b.deterministic.Execute(ctx, req, bound); handled || err != nil {
		return result, err
	}

	if req.WorkItem.Type == workflowsessionRuntime.WorkItemTypeTool {
		return b.executeBaseTool(ctx, req, bound)
	}
	return workflowsessionRuntime.WorkExecutionResult{}, fmt.Errorf(
		"unknown bound work type %T",
		bound.Private,
	)
}

func (b *Binder) ResolveWait(
	ctx context.Context,
	req workflowsessionRuntime.WaitResolutionRequest,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	if result, handled, err := b.deterministic.ResolveWait(ctx, req); handled || err != nil {
		return result, err
	}

	return b.resolveBaseToolWait(ctx, req)
}

func (b *Binder) CloseExecutionBinding(
	ctx context.Context,
	executionID workflowsessionRuntime.ExecutionID,
) error {
	return nil
}

func (b *Binder) CloseProgramFrameBinding(
	ctx context.Context,
	executionID workflowsessionRuntime.ExecutionID,
	frameID workflowsessionRuntime.ProgramFrameID,
) error {
	return nil
}

func (b *Binder) ValidatePortPlans(
	_ context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) error {
	if len(request.WorkItem.Ports) == 0 {
		return nil
	}

	switch request.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeTool:
		return validateToolPortTransport(request.WorkItem)

	case workflowsessionRuntime.WorkItemTypeService,
		workflowsessionRuntime.WorkItemTypeActivity:
		return errors.New(
			"service and activity transport must be validated by the workflow binding layer",
		)

	default:
		return errors.New(
			"port adaptation is unavailable for this work item",
		)
	}
}

func (b *Binder) bindBaseTool(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	if b == nil || b.toolExecutors == nil || req.WorkItem.Input.Tool == nil {
		return workflowsessionRuntime.BindResult{}, errors.New(
			"workflow tool binding is unavailable",
		)
	}

	proposal := req.WorkItem.Input.Tool.Proposal
	if proposal.Binding.Kind == basesession.ToolBindingKindUnresolved {
		var err error
		proposal, err = b.resolveWorkflowToolProposal(
			ctx,
			req.WorkItem.Input.Tool,
			proposal,
		)
		if err != nil {
			return workflowsessionRuntime.BindResult{}, err
		}
	}
	if err := proposal.Validate(); err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	call := baseToolCall(proposal)
	evaluation, err := b.toolExecutors.EvaluateTool(
		ctx,
		basesession.ToolExecutionRequest{
			SessionID: req.Session.ID,
			ToolCall:  call,
		},
	)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	semantic := baseToolSemanticBinding(req.WorkItem, proposal)
	switch evaluation.Decision {
	case basesession.ToolEvaluationAllowed:
		return workflowsessionRuntime.BindResult{
			SemanticBinding: semantic,
			BoundToolCall:   &proposal,
			Private: boundBaseTool{
				call:          call,
				authorization: evaluation.Authorization,
			},
		}, nil

	case basesession.ToolEvaluationDenied:
		result := basesession.ToolExecutionResult{
			HasResult: true,
			Kind:      basesession.ToolResultKindError,
			Text:      evaluation.Reason,
			Error:     evaluation.Reason,
		}
		if evaluation.Result != nil {
			result = *evaluation.Result
		}
		return workflowsessionRuntime.BindResult{
			SemanticBinding: semantic,
			BoundToolCall:   &proposal,
			ImmediateOutput: workflowToolOutput(result),
		}, nil

	case basesession.ToolEvaluationWait:
		if evaluation.Wait == nil {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"tool evaluator returned a wait without details",
			)
		}
		return workflowsessionRuntime.BindResult{
			SemanticBinding: semantic,
			BoundToolCall:   &proposal,
			Wait: &workflowsessionRuntime.WaitRequest{
				Kind:               workflowsessionRuntime.WaitKind(evaluation.Wait.Kind),
				Summary:            evaluation.Wait.Summary,
				InputSchema:        evaluation.Wait.InputSchema,
				AllowedResolutions: workflowWaitResolutions(evaluation.Wait.AllowedResolutions),
				Deadline:           evaluation.Wait.ExpiresAt,
				RuntimeBound:       true,
			},
			Private: boundBaseToolWait{
				call:              call,
				executorReference: evaluation.Wait.ExecutorReference,
			},
		}, nil

	default:
		return workflowsessionRuntime.BindResult{}, errors.New(
			"tool evaluator returned an unsupported decision",
		)
	}
}

func (b *Binder) resolveWorkflowToolProposal(
	ctx context.Context,
	work *workflowsessionRuntime.ToolWork,
	proposal basesession.ToolCallProposal,
) (basesession.ToolCallProposal, error) {
	if work == nil {
		return basesession.ToolCallProposal{}, errors.New(
			"workflow tool payload is unavailable",
		)
	}
	switch {
	case work.Target != nil:
		name, binding, err := b.goTools.BindPinnedGoTool(ctx, *work.Target)
		if err != nil {
			return basesession.ToolCallProposal{}, err
		}
		if proposal.Name != "" && proposal.Name != name {
			return basesession.ToolCallProposal{}, errors.New(
				"workflow Tool name changed since admission",
			)
		}
		proposal.Name = name
		proposal.Binding = binding
		return proposal, nil

	case work.MCP != nil:
		if err := contributionruntime.VerifyArtifactPin(
			ctx,
			b.artifacts,
			work.MCP.Server,
		); err != nil {
			return basesession.ToolCallProposal{}, err
		}
		serverID, err := mcpruntime.ServerIDForArtifactPin(work.MCP.Server)
		if err != nil {
			return basesession.ToolCallProposal{}, err
		}
		if proposal.Name != "" && proposal.Name != work.MCP.ToolName {
			return basesession.ToolCallProposal{}, errors.New(
				"workflow MCP Tool name changed since admission",
			)
		}
		data, err := mcpruntime.ToolBindingDataForMapping(
			invocation.MappedToolBinding{
				Server:           serverID,
				ProviderToolName: work.MCP.ProviderToolName,
				ChoiceID:         work.MCP.ChoiceID,
				ToolName:         work.MCP.ToolName,
				ToolDigest:       work.MCP.ToolDigest,
				ApprovalRule:     mcpApprovalRule(work.MCP.ApprovalRule),
				ExecutionMode:    mcpExecutionMode(work.MCP.ExecutionMode),
			},
		)
		if err != nil {
			return basesession.ToolCallProposal{}, err
		}
		proposal.Name = work.MCP.ProviderToolName
		proposal.ChoiceID = work.MCP.ChoiceID
		proposal.Binding = basesession.ToolBinding{
			Kind: basesession.ToolBindingKindMCP,
			Data: data,
		}
		return proposal, nil

	default:
		return basesession.ToolCallProposal{}, errors.New(
			"unresolved workflow Tool has no typed target",
		)
	}
}

func (b *Binder) executeBaseTool(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
	bound workflowsessionRuntime.BoundWork,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	private, found := bound.Private.(boundBaseTool)
	if !found {
		return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
			"workflow Tool has no BaseSession execution binding",
		)
	}
	result, err := b.toolExecutors.ExecuteTool(
		ctx,
		basesession.ToolExecutionRequest{
			SessionID:     req.Session.ID,
			ToolCall:      private.call,
			Authorization: private.authorization,
		},
	)
	if err != nil {
		return workflowToolFailure(req.WorkItem.Effect, err), nil
	}
	return workflowToolResult(result), nil
}

func (b *Binder) resolveBaseToolWait(
	ctx context.Context,
	req workflowsessionRuntime.WaitResolutionRequest,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	private, found := req.Private.(boundBaseToolWait)
	if !found {
		return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
			"workflow Tool wait has no BaseSession resolver binding",
		)
	}
	resolution, err := b.toolExecutors.ResolveToolWait(
		ctx,
		basesession.ToolWaitResolutionRequest{
			SessionID:         req.Session.ID,
			TurnID:            "",
			ToolCall:          private.call,
			Resolution:        basesession.WaitResolution(req.Resolution),
			Input:             req.Response,
			ExecutorReference: private.executorReference,
		},
	)
	if err != nil {
		return workflowsessionRuntime.WaitResolutionResult{}, err
	}

	switch resolution.Status {
	case basesession.ToolWaitResolutionApproved:
		semantic := baseToolSemanticBinding(
			req.WorkItem,
			proposalFromBaseToolCall(private.call),
		)
		return workflowsessionRuntime.WaitResolutionResult{
			Resume: true,
			Bound: &workflowsessionRuntime.BoundWork{
				SemanticBinding: semantic,
				Private: boundBaseTool{
					call:          private.call,
					authorization: resolution.Authorization,
				},
			},
		}, nil
	case basesession.ToolWaitResolutionDenied:
		result := basesession.ToolExecutionResult{
			HasResult: true,
			Kind:      basesession.ToolResultKindError,
			Text:      "tool execution was denied",
			Error:     "tool execution was denied",
		}
		if resolution.Result != nil {
			result = *resolution.Result
		}
		return workflowsessionRuntime.WaitResolutionResult{
			Output:    workflowToolOutput(result),
			Confirmed: true,
		}, nil
	default:
		return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
			"tool wait resolver returned an unsupported status",
		)
	}
}

func baseToolCall(
	proposal basesession.ToolCallProposal,
) basesession.ToolCall {
	return basesession.ToolCall{
		ID:              proposal.ID,
		ProviderCallID:  proposal.ProviderCallID,
		Name:            proposal.Name,
		ChoiceID:        proposal.ChoiceID,
		DisplayName:     proposal.DisplayName,
		Description:     proposal.Description,
		Type:            proposal.Type,
		Arguments:       proposal.Arguments,
		Binding:         proposal.Binding,
		Required:        proposal.Required,
		ProviderManaged: proposal.ProviderManaged,
		Automatic:       proposal.Automatic,
		Source:          proposal.Source,
	}
}

func proposalFromBaseToolCall(
	call basesession.ToolCall,
) basesession.ToolCallProposal {
	return basesession.ToolCallProposal{
		ID:              call.ID,
		ProviderCallID:  call.ProviderCallID,
		Name:            call.Name,
		ChoiceID:        call.ChoiceID,
		DisplayName:     call.DisplayName,
		Description:     call.Description,
		Type:            call.Type,
		Arguments:       call.Arguments,
		Binding:         call.Binding,
		Required:        call.Required,
		ProviderManaged: call.ProviderManaged,
		Automatic:       call.Automatic,
		Source:          call.Source,
	}
}

func baseToolSemanticBinding(
	item workflowsessionRuntime.WorkItem,
	proposal basesession.ToolCallProposal,
) workflowsessionRuntime.SemanticBinding {
	return workflowsessionRuntime.SemanticBinding{
		Version: "base-tool/v1",
		TargetFingerprint: string(proposal.Binding.Kind) +
			":" + string(proposal.ID),
		BoundAt: time.Now().UTC(),
	}
}

func workflowWaitResolutions(
	values []basesession.WaitResolution,
) []workflowsessionRuntime.WaitResolution {
	output := make(
		[]workflowsessionRuntime.WaitResolution,
		0,
		len(values),
	)
	for _, value := range values {
		output = append(
			output,
			workflowsessionRuntime.WaitResolution(value),
		)
	}
	return output
}

func workflowToolOutput(
	result basesession.ToolExecutionResult,
) *workflowsessionRuntime.WorkItemOutput {
	if !result.Structured.Valid() {
		result.Structured = jsonutil.MustCanonicalValue(struct {
			Kind  basesession.ToolResultKind `json:"kind"`
			Text  string                     `json:"text,omitempty"`
			Error string                     `json:"error,omitempty"`
		}{
			Kind:  result.Kind,
			Text:  result.Text,
			Error: result.Error,
		})
	}
	return &workflowsessionRuntime.WorkItemOutput{
		Value: result.Structured,
		Tool:  &result,
	}
}

func workflowToolResult(
	result basesession.ToolExecutionResult,
) workflowsessionRuntime.WorkExecutionResult {
	output := workflowToolOutput(result)
	if result.Kind != basesession.ToolResultKindUncertain {
		return workflowsessionRuntime.WorkExecutionResult{
			Output:    output,
			Confirmed: true,
		}
	}
	effect := workflowsessionRuntime.EffectStateUncertain
	return workflowsessionRuntime.WorkExecutionResult{
		Output: output,
		Error: workflowsessionRuntime.ClassifyDomainError(
			errors.New(result.Error),
			"tool_outcome_uncertain",
			workflowsessionRuntime.ErrorCategoryUncertainty,
		),
		Confirmed:   false,
		EffectState: &effect,
	}
}

func workflowToolFailure(
	effect workflowsessionRuntime.EffectContract,
	cause error,
) workflowsessionRuntime.WorkExecutionResult {
	result := basesession.ToolExecutionResult{
		HasResult: true,
		Kind:      basesession.ToolResultKindError,
		Text:      cause.Error(),
		Error:     cause.Error(),
	}
	if effect.Kind == workflowsessionRuntime.EffectKindRead {
		state := workflowsessionRuntime.EffectStateNotApplicable
		return workflowsessionRuntime.WorkExecutionResult{
			Output:      workflowToolOutput(result),
			Confirmed:   true,
			EffectState: &state,
		}
	}
	state := workflowsessionRuntime.EffectStateUncertain
	return workflowsessionRuntime.WorkExecutionResult{
		Output: workflowToolOutput(result),
		Error: workflowsessionRuntime.ClassifyDomainError(
			cause,
			"tool_execution_failed",
			workflowsessionRuntime.ErrorCategoryUncertainty,
		),
		Confirmed:   false,
		EffectState: &state,
	}
}

func mcpApprovalRule(value string) mcppolicy.MCPApprovalRule {
	return mcppolicy.MCPApprovalRule(value)
}

func mcpExecutionMode(value string) mcppolicy.MCPExecutionMode {
	return mcppolicy.MCPExecutionMode(value)
}
