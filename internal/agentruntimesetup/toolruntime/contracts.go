package toolruntime

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	llmtoolsSpec "github.com/flexigpt/llmtools-go/spec"
)

// GoToolCaller is the narrow application capability used to invoke a Go Tool.
// It contains no Artifact Store dependency and is shared by BaseSession and
// Workflow setup.
type GoToolCaller interface {
	CallGoTool(
		ctx context.Context,
		function string,
		args json.RawMessage,
		timeout time.Duration,
	) ([]llmtoolsSpec.ToolOutputUnion, error)
}

// Router routes Session Tool work by its durable binding kind. Session owns
// Tool-call lifecycle state; Tool Runtime owns executor registration.
type Router struct {
	executors map[basesession.ToolBindingKind]basesession.ToolExecutor
}

func NewRouter(
	executors map[basesession.ToolBindingKind]basesession.ToolExecutor,
) (*Router, error) {
	if len(executors) == 0 {
		return nil, errors.New("tool runtime router has no executors")
	}

	copied := make(
		map[basesession.ToolBindingKind]basesession.ToolExecutor,
		len(executors),
	)
	for kind, executor := range executors {
		if kind == "" || executor == nil {
			continue
		}
		copied[kind] = executor
	}
	if len(copied) == 0 {
		return nil, errors.New("tool runtime router has no usable executors")
	}

	return &Router{executors: copied}, nil
}

func (r *Router) EvaluateTool(
	ctx context.Context,
	request basesession.ToolExecutionRequest,
) (basesession.ToolEvaluation, error) {
	executor, err := r.executorFor(request.ToolCall.Binding.Kind)
	if err != nil {
		return deniedToolEvaluation(err)
	}

	return executor.EvaluateTool(ctx, request)
}

func (r *Router) ExecuteTool(
	ctx context.Context,
	request basesession.ToolExecutionRequest,
) (basesession.ToolExecutionResult, error) {
	executor, err := r.executorFor(request.ToolCall.Binding.Kind)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}

	return executor.ExecuteTool(ctx, request)
}

func (r *Router) ResolveToolWait(
	ctx context.Context,
	request basesession.ToolWaitResolutionRequest,
) (basesession.ToolWaitResolution, error) {
	executor, err := r.executorFor(request.ToolCall.Binding.Kind)
	if err != nil {
		return basesession.ToolWaitResolution{}, err
	}

	return executor.ResolveToolWait(ctx, request)
}

func (r *Router) executorFor(
	kind basesession.ToolBindingKind,
) (basesession.ToolExecutor, error) {
	if r == nil {
		return nil, errors.New("tool runtime router is unavailable")
	}

	executor := r.executors[kind]
	if executor == nil {
		return nil, fmt.Errorf(
			"no tool runtime executor is registered for binding kind %q",
			kind,
		)
	}
	return executor, nil
}

func deniedToolEvaluation(
	err error,
) (basesession.ToolEvaluation, error) {
	return basesession.ToolEvaluation{
		Decision: basesession.ToolEvaluationDenied,
		Reason:   err.Error(),
		Result: &basesession.ToolExecutionResult{
			HasResult: true,
			Kind:      basesession.ToolResultKindError,
			Text:      err.Error(),
			Error:     err.Error(),
		},
	}, nil
}
