package toolruntime

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	toolv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool/contract/v1"
)

// GoBinding is durable semantic evidence for one Go Tool call. It contains an
// immutable Artifact Definition witness, not an allocation request.
type GoBinding struct {
	Target    composition.CapabilityTarget `json:"target"`
	Used      basesession.ResolvedArtifact `json:"used"`
	TimeoutMS int                          `json:"timeoutMS,omitempty"`
}

// GoExecutor owns Go Tool invocation. It resolves current Tool availability
// and verifies that the durable binding still identifies the same executable
// Tool definition before invoking local code.
type GoExecutor struct {
	tools  *toolAPI.Service
	caller GoToolCaller
}

func NewGoToolExecutor(
	tools *toolAPI.Service,
	caller GoToolCaller,
) (*GoExecutor, error) {
	if tools == nil || caller == nil {
		return nil, errors.New(
			"go tool executor dependencies are incomplete",
		)
	}

	return &GoExecutor{
		tools:  tools,
		caller: caller,
	}, nil
}

func (e *GoExecutor) EvaluateTool(
	_ context.Context,
	_ basesession.ToolExecutionRequest,
) (basesession.ToolEvaluation, error) {
	return basesession.ToolEvaluation{
		Decision: basesession.ToolEvaluationAllowed,
	}, nil
}

// BindPinnedGoTool verifies a Workflow-captured Tool pin and produces the
// same durable BaseSession binding that normal Session setup produces.
func (e *GoExecutor) BindPinnedGoTool(
	ctx context.Context,
	pin basesession.ArtifactPin,
) (string, basesession.ToolBinding, error) {
	if e == nil || e.tools == nil {
		return "", basesession.ToolBinding{}, errors.New(
			"go tool executor is unavailable",
		)
	}

	resolved, target, err := ResolvePinnedTool(ctx, e.tools, pin)
	if err != nil {
		return "", basesession.ToolBinding{}, err
	}
	if resolved.Tool.Implementation.Kind != toolv1.ImplementationKindGo {
		return "", basesession.ToolBinding{}, fmt.Errorf(
			"tool %q is not a Go Tool",
			resolved.Tool.Name,
		)
	}

	binding, err := GoToolBindingForResolvedTool(resolved, target)
	if err != nil {
		return "", basesession.ToolBinding{}, err
	}
	return string(resolved.Tool.Name), binding, nil
}

// GoToolBindingForResolvedTool is the one durable Go Tool binding encoder.
// Normal Session setup and direct Workflow Tool nodes both use this function.
func GoToolBindingForResolvedTool(
	resolved toolAPI.ResolvedToolView,
	target composition.CapabilityTarget,
) (basesession.ToolBinding, error) {
	if resolved.Tool.Implementation.Kind != toolv1.ImplementationKindGo {
		return basesession.ToolBinding{}, errors.New(
			"resolved Tool is not a Go Tool",
		)
	}
	if strings.TrimSpace(resolved.Tool.Implementation.Function) == "" {
		return basesession.ToolBinding{}, errors.New(
			"resolved Go Tool has no function",
		)
	}

	artifact := resolved.Tool.Artifact
	ref := artifactModel.ArtifactRef{
		RootID:     artifact.RootID,
		ArtifactID: artifact.ID,
	}
	if target.Form != composition.TargetFormArtifact ||
		target.Artifact == nil ||
		*target.Artifact != ref {
		return basesession.ToolBinding{}, errors.New(
			"resolved Go Tool target differs from its Artifact identity",
		)
	}

	raw, err := jsonutil.MarshalCanonicalObject(
		GoBinding{
			Target: target,
			Used:   *resolvedArtifact(resolved),
		},
		1<<20,
	)
	if err != nil {
		return basesession.ToolBinding{}, err
	}
	data, err := jsonutil.CanonicalValueFrom(raw)
	if err != nil {
		return basesession.ToolBinding{}, err
	}
	return basesession.ToolBinding{
		Kind: basesession.ToolBindingKindGo,
		Data: data,
	}, nil
}

func (e *GoExecutor) ExecuteTool(
	ctx context.Context,
	request basesession.ToolExecutionRequest,
) (basesession.ToolExecutionResult, error) {
	binding, err := jsonutil.DecodeCanonicalValue[GoBinding](
		request.ToolCall.Binding.Data,
	)
	if err != nil {
		return basesession.ToolExecutionResult{}, fmt.Errorf(
			"decode Go Tool binding: %w",
			err,
		)
	}
	if binding.TimeoutMS < 0 {
		return basesession.ToolExecutionResult{}, errors.New(
			"go Tool timeout cannot be negative",
		)
	}

	resolved, err := e.tools.ResolveToolTarget(ctx, binding.Target)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}

	current := resolvedArtifact(resolved)
	if err := ValidateGoBindingCurrent(binding, current); err != nil {
		return basesession.ToolExecutionResult{}, err
	}

	if resolved.Tool.Implementation.Kind != toolv1.ImplementationKindGo {
		return basesession.ToolExecutionResult{}, fmt.Errorf(
			"tool %q is not a Go Tool",
			resolved.Tool.Name,
		)
	}

	args := request.ToolCall.Arguments.Clone()
	if len(bytes.TrimSpace(args)) == 0 {
		args = jsonutil.CanonicalValue(`{}`)
	}
	canonicalArgs, err := jsonutil.Canonicalize(args)
	if err != nil {
		return basesession.ToolExecutionResult{}, fmt.Errorf(
			"go Tool arguments are invalid JSON: %w",
			err,
		)
	}

	outputs, invokeErr := e.caller.CallGoTool(
		ctx,
		resolved.Tool.Implementation.Function,
		json.RawMessage(canonicalArgs),
		durationMilliseconds(binding.TimeoutMS),
	)

	adapted, err := AdaptToolOutputs(outputs)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}
	structured, err := jsonutil.CanonicalValueFrom(adapted.Structured)
	if err != nil {
		return basesession.ToolExecutionResult{}, err
	}

	result := basesession.ToolExecutionResult{
		HasResult:  true,
		Kind:       basesession.ToolResultKindSuccess,
		Text:       adapted.Text,
		Contents:   adapted.Contents,
		Structured: structured,
	}
	if invokeErr != nil {
		result.Kind = basesession.ToolResultKindUncertain
		result.Error = invokeErr.Error()
	}

	return result, nil
}

func (e *GoExecutor) ResolveToolWait(
	_ context.Context,
	_ basesession.ToolWaitResolutionRequest,
) (basesession.ToolWaitResolution, error) {
	return basesession.ToolWaitResolution{}, errors.New(
		"go Tool execution does not expose an approval wait",
	)
}

// ValidateGoBindingCurrent prevents a pending Tool call from silently
// executing a changed Tool definition. Revision changes alone are allowed
// because local metadata may change without changing executable semantics.
func ValidateGoBindingCurrent(
	binding GoBinding,
	current *basesession.ResolvedArtifact,
) error {
	if err := binding.Target.Validate(); err != nil {
		return fmt.Errorf("invalid persisted Go Tool target: %w", err)
	}

	if binding.Target.Form != composition.TargetFormArtifact ||
		binding.Target.Artifact == nil {
		return errors.New(
			"go Tool binding must retain an Artifact-backed Tool target",
		)
	}

	if strings.TrimSpace(binding.Used.RootID) == "" ||
		strings.TrimSpace(binding.Used.ArtifactID) == "" ||
		strings.TrimSpace(binding.Used.Digest) == "" {
		return errors.New(
			"go Tool binding has no immutable Artifact Definition witness",
		)
	}

	if string(binding.Target.Artifact.RootID) != binding.Used.RootID ||
		string(binding.Target.Artifact.ArtifactID) != binding.Used.ArtifactID {
		return errors.New(
			"go Tool binding target and Artifact Definition witness differ",
		)
	}

	if current == nil {
		return errors.New("current Go Tool Artifact witness is unavailable")
	}
	if current.RootID != binding.Used.RootID ||
		current.ArtifactID != binding.Used.ArtifactID {
		return errors.New(
			"go Tool Artifact identity changed since Tool call preparation",
		)
	}
	if strings.TrimSpace(current.Digest) == "" ||
		current.Digest != binding.Used.Digest {
		return errors.New(
			"go Tool Definition changed since Tool call preparation",
		)
	}

	return nil
}

func resolvedArtifact(
	value toolAPI.ResolvedToolView,
) *basesession.ResolvedArtifact {
	digest := ""
	if value.Tool.Artifact.ResolvedDefinition != nil {
		digest = string(*value.Tool.Artifact.ResolvedDefinition)
	}

	return &basesession.ResolvedArtifact{
		RootID:     string(value.Tool.Artifact.RootID),
		ArtifactID: string(value.Tool.Artifact.ID),
		Revision:   basesession.Revision(value.Tool.Artifact.Revision),
		Digest:     digest,
	}
}

func durationMilliseconds(
	value int,
) time.Duration {
	if value <= 0 {
		return 0
	}
	return time.Duration(value) * time.Millisecond
}
