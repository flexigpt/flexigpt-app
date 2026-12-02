package workflowsessionruntime

import (
	"context"
	"errors"
	"fmt"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

// boundTool is process-private setup routing state. Session Runtime persists
// only the semantic binding returned by the owning domain executor.
type boundTool struct {
	Call          workflowsessionRuntime.ToolCall
	DomainPrivate any
}

// boundToolWait retains a domain-owned wait resolver value. It is never
// serialized and is discarded during Session Runtime recovery.
type boundToolWait struct {
	Call          workflowsessionRuntime.ToolCall
	DomainPrivate any
}

func (b *Binder) bindTool(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	payload := req.WorkItem.Input.Tool
	if payload == nil {
		return workflowsessionRuntime.BindResult{}, errors.New("tool payload is missing")
	}

	call := payload.Call
	if call.Binding.Kind == workflowsessionRuntime.ToolBindingKindUnresolved {
		switch {
		case payload.MCP != nil:
			if b.mcpTools == nil {
				return workflowsessionRuntime.BindResult{}, errors.New(
					"session v3 mcp tool runtime is unavailable",
				)
			}
			value, err := b.mcpTools.BindWorkflowTool(ctx, payload)
			if err != nil {
				return workflowsessionRuntime.BindResult{}, err
			}
			call = value

		case payload.Target != nil:
			if b.goTools == nil {
				return workflowsessionRuntime.BindResult{}, errors.New(
					"session v3 tool runtime is unavailable",
				)
			}
			value, err := b.goTools.BindWorkflowTool(ctx, payload)
			if err != nil {
				return workflowsessionRuntime.BindResult{}, err
			}
			call = value

		default:
			return workflowsessionRuntime.BindResult{}, fmt.Errorf(
				"unresolved tool work item %q has no typed target",
				req.WorkItem.ID,
			)
		}
	}
	if err := call.Validate(); err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	effectiveRequest, err := requestWithBoundTool(req, call)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	switch call.Binding.Kind {
	case workflowsessionRuntime.ToolBindingKindGo:
		if b.goTools == nil {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"session v3 tool runtime is unavailable",
			)
		}
		semantic, err := b.goTools.BindGo(ctx, effectiveRequest.WorkItem.Input.Tool)
		if err != nil {
			return workflowsessionRuntime.BindResult{}, err
		}
		return workflowsessionRuntime.BindResult{
			SemanticBinding: semantic,
			Private:         boundTool{Call: call},
			BoundToolCall:   &call,
		}, nil

	case workflowsessionRuntime.ToolBindingKindMCP:
		if b.mcpTools == nil {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"session v3 mcp tool runtime is unavailable",
			)
		}
		result, handled, err := b.mcpTools.Bind(ctx, effectiveRequest)
		if err != nil {
			return workflowsessionRuntime.BindResult{}, err
		}
		if !handled {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"mcp tool runtime declined an mcp tool binding",
			)
		}
		return wrapMCPBindResult(result, call)

	case workflowsessionRuntime.ToolBindingKindSkill:
		if b.skillTools == nil {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"session v3 skill runtime is unavailable",
			)
		}
		semantic, err := b.skillTools.Bind(
			ctx,
			effectiveRequest,
			effectiveRequest.WorkItem.Input.Tool,
		)
		if err != nil {
			return workflowsessionRuntime.BindResult{}, err
		}
		return workflowsessionRuntime.BindResult{
			SemanticBinding: semantic,
			Private:         boundTool{Call: call},
			BoundToolCall:   &call,
		}, nil

	case workflowsessionRuntime.ToolBindingKindProvider:
		return workflowsessionRuntime.BindResult{}, fmt.Errorf(
			"provider-managed tool %q requires a typed model execution plan",
			call.Name,
		)

	default:
		return workflowsessionRuntime.BindResult{}, fmt.Errorf(
			"unsupported tool binding kind %q",
			call.Binding.Kind,
		)
	}
}

func (b *Binder) executeTool(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
	bound workflowsessionRuntime.BoundWork,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	private, found := bound.Private.(boundTool)
	if !found {
		return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
			"tool work item has no typed domain binding",
		)
	}

	effectiveRequest, err := requestWithBoundTool(req, private.Call)
	if err != nil {
		return workflowsessionRuntime.WorkExecutionResult{}, err
	}
	payload := effectiveRequest.WorkItem.Input.Tool

	switch private.Call.Binding.Kind {
	case workflowsessionRuntime.ToolBindingKindGo:
		if b.goTools == nil {
			return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
				"session v3 tool runtime is unavailable",
			)
		}
		result, executeErr := b.goTools.ExecuteGo(
			ctx,
			payload,
			effectiveRequest.WorkItem.Effect,
		)
		if executeErr != nil {
			return workflowsessionRuntime.WorkExecutionResult{}, executeErr
		}
		return result, nil

	case workflowsessionRuntime.ToolBindingKindMCP:
		if b.mcpTools == nil {
			return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
				"session v3 mcp tool runtime is unavailable",
			)
		}
		result, handled, err := b.mcpTools.Execute(
			ctx,
			effectiveRequest,
			workflowsessionRuntime.BoundWork{
				SemanticBinding: bound.SemanticBinding,
				Private:         private.DomainPrivate,
			},
		)
		if err != nil {
			return workflowsessionRuntime.WorkExecutionResult{}, err
		}
		if !handled {
			return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
				"mcp tool runtime declined an mcp tool execution",
			)
		}
		return result, nil

	case workflowsessionRuntime.ToolBindingKindSkill:
		if b.skillTools == nil {
			return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
				"session v3 skill runtime is unavailable",
			)
		}
		result, handled, err := b.skillTools.Execute(
			ctx,
			effectiveRequest,
			payload,
		)
		if err != nil {
			return workflowsessionRuntime.WorkExecutionResult{}, err
		}
		if !handled {
			return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
				"skill runtime declined a skill tool execution",
			)
		}
		return result, nil

	case workflowsessionRuntime.ToolBindingKindProvider:
		return workflowsessionRuntime.WorkExecutionResult{}, errors.New(
			"provider-managed tool cannot execute as a local work item",
		)

	default:
		return workflowsessionRuntime.WorkExecutionResult{}, fmt.Errorf(
			"unsupported tool binding kind %q",
			private.Call.Binding.Kind,
		)
	}
}

func (b *Binder) resolveToolWait(
	ctx context.Context,
	req workflowsessionRuntime.WaitResolutionRequest,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	private, found := req.Private.(boundToolWait)
	if !found {
		return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
			"wait has no registered session v3 domain resolver",
		)
	}
	if b.mcpTools == nil {
		return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
			"session v3 mcp tool runtime is unavailable",
		)
	}

	effectiveRequest, err := requestWithBoundTool(
		workflowsessionRuntime.WorkDispatchRequest{
			Session:   req.Session,
			Execution: req.Execution,
			WorkItem:  req.WorkItem,
		},
		private.Call,
	)
	if err != nil {
		return workflowsessionRuntime.WaitResolutionResult{}, err
	}

	domainRequest := req
	domainRequest.WorkItem = effectiveRequest.WorkItem
	domainRequest.Private = private.DomainPrivate
	result, handled, err := b.mcpTools.ResolveWait(ctx, domainRequest)
	if err != nil {
		return workflowsessionRuntime.WaitResolutionResult{}, err
	}
	if !handled {
		return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
			"mcp tool runtime declined an mcp approval resolution",
		)
	}
	if result.Resume {
		if result.Bound == nil || result.Bound.Private == nil {
			return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
				"mcp approval resolution returned no execution binding",
			)
		}
		result.Bound.Private = boundTool{
			Call:          private.Call,
			DomainPrivate: result.Bound.Private,
		}
	}
	return result, nil
}

func requestWithBoundTool(
	request workflowsessionRuntime.WorkDispatchRequest,
	call workflowsessionRuntime.ToolCall,
) (workflowsessionRuntime.WorkDispatchRequest, error) {
	if request.WorkItem.Input.Tool == nil {
		return workflowsessionRuntime.WorkDispatchRequest{}, errors.New(
			"tool work item payload is missing",
		)
	}

	payload := *request.WorkItem.Input.Tool
	payload.Call = call
	input := request.WorkItem.Input
	input.Tool = &payload
	request.WorkItem.Input = input
	return request, nil
}

func wrapMCPBindResult(
	result workflowsessionRuntime.BindResult,
	call workflowsessionRuntime.ToolCall,
) (workflowsessionRuntime.BindResult, error) {
	switch {
	case result.Wait != nil:
		if result.Private == nil {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"mcp tool wait has no private resolver state",
			)
		}
		result.Private = boundToolWait{
			Call:          call,
			DomainPrivate: result.Private,
		}

	case result.ImmediateOutput != nil:
		result.Private = nil

	default:
		if result.Private == nil {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"mcp tool binding has no private execution state",
			)
		}
		result.Private = boundTool{
			Call:          call,
			DomainPrivate: result.Private,
		}
	}
	boundCall := call
	result.BoundToolCall = &boundCall
	return result, nil
}
