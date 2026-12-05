package toolruntime

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strings"

	inferenceSpec "github.com/flexigpt/inference-go/spec"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	toolv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool/contract/v1"
)

const (
	workflowGoChoicePrefix  = "workflow-go"
	workflowSDKChoicePrefix = "workflow-sdk"
	workflowChoicePrefix    = "prepared-choice:"
)

// ErrProviderManagedWorkflowTool prevents a provider SDK Tool Artifact from
// being treated as a locally executable Tool. Such a Tool must be executed by
// its typed Model plan, not by a synthetic local success result.
var ErrProviderManagedWorkflowTool = errors.New(
	"provider-managed sdk tool requires a typed model execution plan",
)

// WorkflowToolPreparer performs source-pinned Tool inspection used only during
// Workflow admission. Direct Workflow execution uses GoExecutor and the
// BaseSession ToolExecutor contract.
type WorkflowToolPreparer struct {
	tools *toolAPI.Service
}

func NewWorkflowToolPreparer(
	tools *toolAPI.Service,
) (*WorkflowToolPreparer, error) {
	if tools == nil {
		return nil, errors.New(
			"workflow tool preparer requires a tool service",
		)
	}
	return &WorkflowToolPreparer{tools: tools}, nil
}

// PrepareWorkflowTool captures the same BaseSession Tool binding used by
// normal Session setup. Direct Workflow Tool WorkItems retain this immutable
// proposal and do not resolve a second binding at dispatch time.
func (p *WorkflowToolPreparer) PrepareWorkflowTool(
	ctx context.Context,
	pin basesession.ArtifactPin,
) (basesession.ToolCallProposal, error) {
	resolved, target, err := ResolvePinnedTool(ctx, p.tools, pin)
	if err != nil {
		return basesession.ToolCallProposal{}, err
	}
	if resolved.Tool.Implementation.Kind == toolv1.ImplementationKindSDK {
		return basesession.ToolCallProposal{}, ErrProviderManagedWorkflowTool
	}
	if resolved.Tool.Implementation.Kind != toolv1.ImplementationKindGo {
		return basesession.ToolCallProposal{}, fmt.Errorf(
			"unsupported workflow tool implementation %q",
			resolved.Tool.Implementation.Kind,
		)
	}

	binding, err := GoToolBindingForResolvedTool(resolved, target)
	if err != nil {
		return basesession.ToolCallProposal{}, err
	}
	return basesession.ToolCallProposal{
		Name: string(resolved.Tool.Name),
		ChoiceID: StableChoiceID(
			workflowGoChoicePrefix,
			pin.RootID,
			pin.ArtifactID,
			pin.Digest,
		),
		DisplayName: firstNonBlank(
			resolved.Tool.DisplayName,
			string(resolved.Tool.Name),
			"Tool",
		),
		Description: strings.TrimSpace(resolved.Tool.Description),
		Type:        inferenceSpec.ToolTypeFunction,
		Required:    true,
		Binding:     binding,
	}, nil
}

func (p *WorkflowToolPreparer) IsProviderManagedWorkflowTool(
	ctx context.Context,
	pin basesession.ArtifactPin,
) (bool, error) {
	resolved, _, err := ResolvePinnedTool(ctx, p.tools, pin)
	if err != nil {
		return false, err
	}

	switch resolved.Tool.Implementation.Kind {
	case toolv1.ImplementationKindGo:
		return false, nil
	case toolv1.ImplementationKindSDK:
		return true, nil
	default:
		return false, fmt.Errorf(
			"unsupported workflow tool implementation %q",
			resolved.Tool.Implementation.Kind,
		)
	}
}

func (p *WorkflowToolPreparer) PrepareProviderManagedWorkflowTool(
	ctx context.Context,
	pin basesession.ArtifactPin,
) (workflowsessionRuntime.ProviderManagedToolChoice, error) {
	resolved, _, err := ResolvePinnedTool(ctx, p.tools, pin)
	if err != nil {
		return workflowsessionRuntime.ProviderManagedToolChoice{}, err
	}
	if resolved.Tool.Implementation.Kind != toolv1.ImplementationKindSDK {
		return workflowsessionRuntime.ProviderManagedToolChoice{},
			ErrProviderManagedWorkflowTool
	}

	choice, proposal, err := workflowProviderToolChoice(resolved)
	if err != nil {
		return workflowsessionRuntime.ProviderManagedToolChoice{}, err
	}

	rawSchema, err := jsonutil.EncodeCanonical(choice.Arguments)
	if err != nil {
		return workflowsessionRuntime.ProviderManagedToolChoice{}, err
	}
	inputSchema, err := jsonutil.CanonicalValueFrom(rawSchema)
	if err != nil {
		return workflowsessionRuntime.ProviderManagedToolChoice{}, err
	}

	userArgumentSchema, err := providerToolUserArgumentSchema(resolved)
	if err != nil {
		return workflowsessionRuntime.ProviderManagedToolChoice{}, err
	}

	value := workflowsessionRuntime.ProviderManagedToolChoice{
		Artifact:           pin,
		Type:               string(choice.Type),
		InputSchema:        inputSchema,
		UserArgumentSchema: userArgumentSchema,
		Call:               proposal,
	}
	if err := value.Validate(); err != nil {
		return workflowsessionRuntime.ProviderManagedToolChoice{}, err
	}
	return value, nil
}

// ResolvePinnedTool resolves a current Tool target and verifies that it still
// matches the immutable Workflow Artifact pin.
func ResolvePinnedTool(
	ctx context.Context,
	tools *toolAPI.Service,
	pin basesession.ArtifactPin,
) (
	toolAPI.ResolvedToolView,
	composition.CapabilityTarget,
	error,
) {
	if tools == nil {
		return toolAPI.ResolvedToolView{},
			composition.CapabilityTarget{},
			errors.New("tool service is unavailable")
	}
	if err := basesession.ValidateArtifactPin(pin); err != nil {
		return toolAPI.ResolvedToolView{},
			composition.CapabilityTarget{},
			err
	}

	ref := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(pin.RootID),
		ArtifactID: artifactModel.ArtifactID(pin.ArtifactID),
	}
	if err := ref.Validate(); err != nil {
		return toolAPI.ResolvedToolView{},
			composition.CapabilityTarget{},
			err
	}

	target, err := tools.MapToolTarget(ctx, ref)
	if err != nil {
		return toolAPI.ResolvedToolView{},
			composition.CapabilityTarget{},
			err
	}
	resolved, err := tools.ResolveToolTarget(ctx, target)
	if err != nil {
		return toolAPI.ResolvedToolView{},
			composition.CapabilityTarget{},
			err
	}

	artifact := resolved.Tool.Artifact
	if artifact.Ref() != ref ||
		artifact.Revision != pin.Revision ||
		artifact.ResolvedDefinition == nil ||
		string(*artifact.ResolvedDefinition) != pin.Digest {
		return toolAPI.ResolvedToolView{},
			composition.CapabilityTarget{},
			errors.New("tool artifact changed since workflow preparation")
	}

	return resolved, target, nil
}

func workflowProviderToolChoice(
	resolved toolAPI.ResolvedToolView,
) (inferenceSpec.ToolChoice, basesession.ToolCallProposal, error) {
	if resolved.Tool.Implementation.Kind != toolv1.ImplementationKindSDK {
		return inferenceSpec.ToolChoice{},
			basesession.ToolCallProposal{},
			ErrProviderManagedWorkflowTool
	}

	name := strings.TrimSpace(string(resolved.Tool.Name))
	if name == "" {
		return inferenceSpec.ToolChoice{},
			basesession.ToolCallProposal{},
			errors.New("resolved sdk tool has no logical name")
	}

	arguments, err := InputSchema(resolved.Tool.InputSchema)
	if err != nil {
		return inferenceSpec.ToolChoice{},
			basesession.ToolCallProposal{},
			err
	}

	artifact := resolved.Tool.Artifact
	if artifact.ResolvedDefinition == nil ||
		strings.TrimSpace(string(*artifact.ResolvedDefinition)) == "" {
		return inferenceSpec.ToolChoice{},
			basesession.ToolCallProposal{},
			errors.New("resolved sdk tool has no definition digest")
	}

	choiceID := StableChoiceID(
		workflowSDKChoicePrefix,
		string(artifact.RootID),
		string(artifact.ID),
		name,
		string(*artifact.ResolvedDefinition),
	)
	choice := inferenceSpec.ToolChoice{
		Type: inferenceSpec.ToolType(
			resolved.Tool.Implementation.SDKToolType,
		),
		ID:          choiceID,
		Name:        name,
		Description: resolved.Tool.Description,
		Arguments:   arguments,
	}
	proposal := basesession.ToolCallProposal{
		ID:              basesession.ToolCallID(workflowChoicePrefix + choiceID),
		Name:            choice.Name,
		ChoiceID:        choice.ID,
		DisplayName:     resolved.Tool.DisplayName,
		Description:     resolved.Tool.Description,
		Type:            choice.Type,
		Arguments:       jsonutil.MustCanonicalValue(map[string]any{}),
		Required:        false,
		ProviderManaged: true,
		Source:          basesession.ToolCallSourceModel,
		Binding: basesession.ToolBinding{
			Kind: basesession.ToolBindingKindProvider,
		},
	}
	return choice, proposal, nil
}

func firstNonBlank(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func providerToolUserArgumentSchema(
	resolved toolAPI.ResolvedToolView,
) (jsonutil.CanonicalValue, error) {
	if resolved.Tool.UserArgSchema == nil ||
		len(bytes.TrimSpace(*resolved.Tool.UserArgSchema)) == 0 {
		return nil, nil
	}
	return jsonutil.CanonicalValueFrom(*resolved.Tool.UserArgSchema)
}
