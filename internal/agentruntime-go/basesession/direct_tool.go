package basesession

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

var ErrDirectToolUnavailable = errors.New("direct tool service is unavailable")

type DirectToolInvocationID string

type DirectToolOrigin string

const (
	DirectToolOriginModel      DirectToolOrigin = "model"
	DirectToolOriginUser       DirectToolOrigin = "user"
	DirectToolOriginApp        DirectToolOrigin = "app"
	DirectToolOriginAutomation DirectToolOrigin = "automation"
)

type DirectToolTargetKind string

const (
	DirectToolTargetArtifact DirectToolTargetKind = "artifact"
	DirectToolTargetMCP      DirectToolTargetKind = "mcp"
)

type DirectToolTarget struct {
	Kind        DirectToolTargetKind `json:"kind"`
	Artifact    *ArtifactSelection   `json:"artifact,omitempty"`
	MCPServer   *ArtifactSelection   `json:"mcpServer,omitempty"`
	MCPToolName string               `json:"mcpToolName,omitempty"`
}

type DirectToolPreparationRequest struct {
	Target DirectToolTarget `json:"target"`
}

type PreparedDirectTool struct {
	Name        string                 `json:"name"`
	DisplayName string                 `json:"displayName,omitempty"`
	Description string                 `json:"description,omitempty"`
	Type        inferenceSpec.ToolType `json:"type,omitempty"`
	Binding     ToolBinding            `json:"binding"`
}

type DirectToolInvocation struct {
	ID        DirectToolInvocationID  `json:"id"`
	Origin    DirectToolOrigin        `json:"origin"`
	Tool      PreparedDirectTool      `json:"tool"`
	Arguments jsonutil.CanonicalValue `json:"arguments,omitempty"`
}

type DirectToolExecutionRequest struct {
	Invocation    DirectToolInvocation    `json:"invocation"`
	Authorization jsonutil.CanonicalValue `json:"-"`
}

type DirectToolWaitResolutionRequest struct {
	Invocation        DirectToolInvocation    `json:"invocation"`
	Resolution        WaitResolution          `json:"resolution"`
	Input             jsonutil.CanonicalValue `json:"input,omitempty"`
	ExecutorReference string                  `json:"-"`
}

type DirectToolService interface {
	PrepareDirectTool(
		ctx context.Context,
		request DirectToolPreparationRequest,
	) (PreparedDirectTool, error)

	EvaluateDirectTool(
		ctx context.Context,
		request DirectToolExecutionRequest,
	) (ToolEvaluation, error)

	ExecuteDirectTool(
		ctx context.Context,
		request DirectToolExecutionRequest,
	) (ToolExecutionResult, error)

	ResolveDirectToolWait(
		ctx context.Context,
		request DirectToolWaitResolutionRequest,
	) (ToolWaitResolution, error)
}

type DirectToolState string

const (
	DirectToolStateWaiting   DirectToolState = "waiting"
	DirectToolStateCompleted DirectToolState = "completed"
)

type DirectToolWait struct {
	Kind               WaitKind                `json:"kind"`
	Summary            jsonutil.CanonicalValue `json:"summary,omitempty"`
	InputSchema        jsonutil.CanonicalValue `json:"inputSchema,omitempty"`
	AllowedResolutions []WaitResolution        `json:"allowedResolutions,omitempty"`
	ExpiresAt          *time.Time              `json:"expiresAt,omitempty"`
}

type DirectToolResponse struct {
	InvocationID DirectToolInvocationID `json:"invocationID"`
	State        DirectToolState        `json:"state"`
	Result       *ToolExecutionResult   `json:"result,omitempty"`
	Wait         *DirectToolWait        `json:"wait,omitempty"`
}

type ExecuteDirectToolCommand struct {
	InvocationID DirectToolInvocationID  `json:"invocationID,omitempty"`
	Origin       DirectToolOrigin        `json:"origin,omitempty"`
	Target       DirectToolTarget        `json:"target"`
	Arguments    jsonutil.CanonicalValue `json:"arguments,omitempty"`
}

type ResolveDirectToolWaitCommand struct {
	InvocationID DirectToolInvocationID  `json:"invocationID"`
	Resolution   WaitResolution          `json:"resolution"`
	Input        jsonutil.CanonicalValue `json:"input,omitempty"`
}

type directToolPending struct {
	invocation        DirectToolInvocation
	executorReference string
	expiresAt         *time.Time
}

func (v DirectToolOrigin) Validate() error {
	switch v {
	case DirectToolOriginModel,
		DirectToolOriginUser,
		DirectToolOriginApp,
		DirectToolOriginAutomation:
		return nil
	default:
		return errors.New("direct tool origin is invalid")
	}
}

func (v DirectToolTarget) Validate() error {
	switch v.Kind {
	case DirectToolTargetArtifact:
		if v.Artifact == nil || v.MCPServer != nil ||
			strings.TrimSpace(v.MCPToolName) != "" {
			return errors.New("direct artifact tool target is invalid")
		}
		return ValidateArtifactSelection(*v.Artifact)

	case DirectToolTargetMCP:
		if v.MCPServer == nil || v.Artifact != nil {
			return errors.New("direct mcp tool target is invalid")
		}
		if err := ValidateArtifactSelection(*v.MCPServer); err != nil {
			return err
		}
		return ValidateID("direct mcp tool name", v.MCPToolName)

	default:
		return errors.New("direct tool target kind is invalid")
	}
}

func (v PreparedDirectTool) Validate() error {
	if err := ValidateID("direct tool name", v.Name); err != nil {
		return err
	}
	switch v.Binding.Kind {
	case ToolBindingKindGo, ToolBindingKindMCP:
	default:
		return errors.New("tool binding is not direct-capable")
	}
	return v.Binding.Validate()
}

func (v DirectToolInvocation) Validate() error {
	if err := ValidateID("direct tool invocation id", string(v.ID)); err != nil {
		return err
	}
	if err := v.Origin.Validate(); err != nil {
		return err
	}
	if err := v.Tool.Validate(); err != nil {
		return err
	}
	if len(v.Arguments) != 0 && !v.Arguments.Valid() {
		return errors.New("direct tool arguments are not canonical json")
	}
	return nil
}

func directToolWaitFromSpec(value ToolWaitSpec) DirectToolWait {
	return DirectToolWait{
		Kind:               value.Kind,
		Summary:            value.Summary.Clone(),
		InputSchema:        value.InputSchema.Clone(),
		AllowedResolutions: append([]WaitResolution(nil), value.AllowedResolutions...),
		ExpiresAt:          cloneTime(value.ExpiresAt),
	}
}

func (r *Runtime) ExecuteDirectTool(
	ctx context.Context,
	command ExecuteDirectToolCommand,
) (DirectToolResponse, error) {
	if command.Origin == "" {
		command.Origin = DirectToolOriginUser
	}
	if command.Origin != DirectToolOriginUser {
		return DirectToolResponse{}, errors.New(
			"direct runtime commands require a user origin",
		)
	}
	if err := command.Origin.Validate(); err != nil {
		return DirectToolResponse{}, err
	}
	if err := command.Target.Validate(); err != nil {
		return DirectToolResponse{}, err
	}
	if len(command.Arguments) != 0 && !command.Arguments.Valid() {
		return DirectToolResponse{}, errors.New(
			"direct tool arguments are not canonical json",
		)
	}

	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return DirectToolResponse{}, ErrRuntimeClosed
	}
	service := r.deps.DirectTools
	r.mu.RUnlock()
	if service == nil {
		return DirectToolResponse{}, ErrDirectToolUnavailable
	}

	tool, err := service.PrepareDirectTool(
		ctx,
		DirectToolPreparationRequest{Target: command.Target},
	)
	if err != nil {
		return DirectToolResponse{}, err
	}

	invocationID := command.InvocationID
	if invocationID == "" {
		invocationID = DirectToolInvocationID(r.newID())
	}
	invocation := DirectToolInvocation{
		ID:        invocationID,
		Origin:    command.Origin,
		Tool:      tool,
		Arguments: command.Arguments.Clone(),
	}
	if err := invocation.Validate(); err != nil {
		return DirectToolResponse{}, err
	}

	evaluation, err := service.EvaluateDirectTool(
		ctx,
		DirectToolExecutionRequest{Invocation: invocation},
	)
	if err != nil {
		return DirectToolResponse{}, err
	}

	switch evaluation.Decision {
	case ToolEvaluationAllowed:
		result, executeErr := service.ExecuteDirectTool(
			ctx,
			DirectToolExecutionRequest{
				Invocation:    invocation,
				Authorization: evaluation.Authorization.Clone(),
			},
		)
		if executeErr != nil {
			return DirectToolResponse{}, executeErr
		}
		return DirectToolResponse{
			InvocationID: invocation.ID,
			State:        DirectToolStateCompleted,
			Result:       &result,
		}, nil

	case ToolEvaluationDenied:
		result := ToolExecutionResult{
			HasResult: true,
			Kind:      ToolResultKindError,
			Text:      evaluation.Reason,
			Error:     evaluation.Reason,
		}
		if evaluation.Result != nil {
			result = *evaluation.Result
		}
		return DirectToolResponse{
			InvocationID: invocation.ID,
			State:        DirectToolStateCompleted,
			Result:       &result,
		}, nil

	case ToolEvaluationWait:
		if evaluation.Wait == nil {
			return DirectToolResponse{}, errors.New(
				"direct tool evaluator returned a wait without details",
			)
		}

		r.mu.Lock()
		if r.closed {
			r.mu.Unlock()
			return DirectToolResponse{}, ErrRuntimeClosed
		}
		r.pruneDirectToolPendingLocked(r.now())
		r.directToolPending[invocation.ID] = directToolPending{
			invocation:        invocation,
			executorReference: evaluation.Wait.ExecutorReference,
			expiresAt:         cloneTime(evaluation.Wait.ExpiresAt),
		}
		r.mu.Unlock()

		wait := directToolWaitFromSpec(*evaluation.Wait)
		return DirectToolResponse{
			InvocationID: invocation.ID,
			State:        DirectToolStateWaiting,
			Wait:         &wait,
		}, nil

	default:
		return DirectToolResponse{}, errors.New(
			"direct tool evaluator returned an unsupported decision",
		)
	}
}

func (r *Runtime) ResolveDirectToolWait(
	ctx context.Context,
	command ResolveDirectToolWaitCommand,
) (DirectToolResponse, error) {
	if err := ValidateID(
		"direct tool invocation id",
		string(command.InvocationID),
	); err != nil {
		return DirectToolResponse{}, err
	}

	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return DirectToolResponse{}, ErrRuntimeClosed
	}
	service := r.deps.DirectTools
	r.mu.RUnlock()
	if service == nil {
		return DirectToolResponse{}, ErrDirectToolUnavailable
	}

	r.mu.Lock()
	r.pruneDirectToolPendingLocked(r.now())
	pending, found := r.directToolPending[command.InvocationID]
	r.mu.Unlock()
	if !found {
		return DirectToolResponse{}, errors.New(
			"direct tool waiting request is unavailable",
		)
	}

	resolution, err := service.ResolveDirectToolWait(
		ctx,
		DirectToolWaitResolutionRequest{
			Invocation:        pending.invocation,
			Resolution:        command.Resolution,
			Input:             command.Input.Clone(),
			ExecutorReference: pending.executorReference,
		},
	)
	if err != nil {
		return DirectToolResponse{}, err
	}

	r.mu.Lock()
	delete(r.directToolPending, command.InvocationID)
	r.mu.Unlock()

	switch resolution.Status {
	case ToolWaitResolutionApproved:
		result, executeErr := service.ExecuteDirectTool(
			ctx,
			DirectToolExecutionRequest{
				Invocation:    pending.invocation,
				Authorization: resolution.Authorization.Clone(),
			},
		)
		if executeErr != nil {
			return DirectToolResponse{}, executeErr
		}
		return DirectToolResponse{
			InvocationID: pending.invocation.ID,
			State:        DirectToolStateCompleted,
			Result:       &result,
		}, nil

	case ToolWaitResolutionDenied:
		result := ToolExecutionResult{
			HasResult: true,
			Kind:      ToolResultKindError,
			Text:      "direct tool execution was denied",
			Error:     "direct tool execution was denied",
		}
		if resolution.Result != nil {
			result = *resolution.Result
		}
		return DirectToolResponse{
			InvocationID: pending.invocation.ID,
			State:        DirectToolStateCompleted,
			Result:       &result,
		}, nil

	default:
		return DirectToolResponse{}, errors.New(
			"direct tool wait resolver returned an unsupported status",
		)
	}
}

func (r *Runtime) pruneDirectToolPendingLocked(now time.Time) {
	for id, pending := range r.directToolPending {
		if pending.expiresAt == nil || now.Before(pending.expiresAt.UTC()) {
			continue
		}
		delete(r.directToolPending, id)
	}
}
