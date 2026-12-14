package workflowruntime

import (
	"context"
	"errors"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/declaration"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
)

const (
	invocationContextInstructions = "instructions"
	invocationContextMessages     = "messages"
	invocationContextDefaults     = "defaults"
	invocationContextConversation = "conversation"
	invocationContextTurnLimits   = "turnLimits"
)

// ModelAgentInvocationAdapter is Workflow setup composition over existing
// Model and Agent APIs. It does not add a Workflow-specific Model or Agent
// domain request contract.
type ModelAgentInvocationAdapter struct {
	models        *modelruntime.SourceResolver
	agents        *agentAPI.Service
	artifacts     artifact.API
	contributions *contributionruntime.Preparer
}

type ModelAgentAdapterOption func(*[]contributionruntime.Option)

func WithInstructionSkillRenderer(
	renderer contributionruntime.InstructionSkillRenderer,
) ModelAgentAdapterOption {
	return func(options *[]contributionruntime.Option) {
		*options = append(*options, contributionruntime.WithInstructionSkillRenderer(renderer))
	}
}

func WithMCPContributionPreparer(
	preparer contributionruntime.MCPContributionPreparer,
) ModelAgentAdapterOption {
	return func(options *[]contributionruntime.Option) {
		*options = append(*options, contributionruntime.WithMCPContributionPreparer(preparer))
	}
}

func NewModelAgentInvocationAdapter(
	models *modelruntime.SourceResolver,
	agents *agentAPI.Service,
	artifacts artifact.API,
	workspaces *workspaceAPI.Service,
	texts *textAPI.Service,
	options ...ModelAgentAdapterOption,
) (*ModelAgentInvocationAdapter, error) {
	if models == nil {
		return nil, errors.New(
			"workflow model invocation adapter dependencies are incomplete",
		)
	}
	contributionOptions := make([]contributionruntime.Option, 0, len(options))
	for _, option := range options {
		if option != nil {
			option(&contributionOptions)
		}
	}
	contributions, err := contributionruntime.New(
		artifacts,
		agents,
		workspaces,
		texts,
		contributionOptions...,
	)
	if err != nil {
		return nil, err
	}
	return &ModelAgentInvocationAdapter{
		models:        models,
		agents:        agents,
		artifacts:     artifacts,
		contributions: contributions,
	}, nil
}

func (*ModelAgentInvocationAdapter) ModelInvocationCapabilities() WorkflowInvocationTargetCapabilities {
	return WorkflowInvocationTargetCapabilities{
		Modes: []workflowsessionRuntime.WorkflowCallMode{
			workflowsessionRuntime.WorkflowCallModeInvoke,
			workflowsessionRuntime.WorkflowCallModeStart,
		},
		ContextForms: []string{
			invocationContextInstructions,
			invocationContextMessages,
			invocationContextDefaults,
			invocationContextConversation,
			invocationContextTurnLimits,
		},
		OutputPorts:       true,
		StreamOutputPorts: true,
	}
}

func (*ModelAgentInvocationAdapter) AgentInvocationCapabilities() WorkflowInvocationTargetCapabilities {
	return WorkflowInvocationTargetCapabilities{
		Modes: []workflowsessionRuntime.WorkflowCallMode{
			workflowsessionRuntime.WorkflowCallModeInvoke,
			workflowsessionRuntime.WorkflowCallModeStart,
			workflowsessionRuntime.WorkflowCallModeHandoff,
		},
		ContextForms: []string{
			invocationContextInstructions,
			invocationContextMessages,
			invocationContextDefaults,
			invocationContextConversation,
			invocationContextTurnLimits,
		},
		OutputPorts:       true,
		StreamOutputPorts: true,
	}
}

// AdmitWorkflowModelTarget resolves the current source-backed Model through
// the existing Model runtime resolver. Credential and provider availability
// remain Model-domain concerns.
func (a *ModelAgentInvocationAdapter) AdmitWorkflowModelTarget(
	ctx context.Context,
	pin basesession.ArtifactPin,
) error {
	ref := contributionruntime.ArtifactRefForPin(pin)
	_, use, err := a.models.ResolveRuntimeModelWithRequestPatch(
		ctx,
		ref,
		nil,
	)
	if err != nil {
		return err
	}
	if use == nil ||
		use.RootID != pin.RootID ||
		use.ArtifactID != pin.ArtifactID ||
		use.Revision != pin.Revision ||
		use.Digest != pin.Digest {
		return errors.New(
			"workflow model target changed during invocation admission",
		)
	}
	return nil
}

// AdmitWorkflowAgentTarget verifies only the Agent source identity. An Agent
// requirement does not itself invoke a Model. Effective Model selection is
// resolved when a Model- or Agent-bearing call is prepared.
func (a *ModelAgentInvocationAdapter) AdmitWorkflowAgentTarget(
	ctx context.Context,
	pin basesession.ArtifactPin,
) error {
	_, err := a.workflowAgentCapabilities(ctx, pin)
	return err
}

// ResolveWorkflowAgentOwnerModel resolves and pins the Model selected by an
// Artifact-backed Agent. Provider SDK Tools use this owner when a Workflow
// invocation supplies an Agent but no explicit Model.
func (a *ModelAgentInvocationAdapter) ResolveWorkflowAgentOwnerModel(
	ctx context.Context,
	pin basesession.ArtifactPin,
) (basesession.ArtifactPin, error) {
	if a == nil || a.artifacts == nil {
		return basesession.ArtifactPin{}, errors.New(
			"workflow agent owner model resolver is unavailable",
		)
	}
	occurrences, err := a.workflowAgentCapabilities(ctx, pin)
	if err != nil {
		return basesession.ArtifactPin{}, err
	}
	for _, occurrence := range occurrences {
		if occurrence.Type != declaration.TypeModel {
			continue
		}
		if occurrence.Status != composition.ResolutionAvailable ||
			occurrence.Target == nil ||
			occurrence.Target.Form != composition.TargetFormArtifact ||
			occurrence.Target.Artifact == nil {
			if occurrence.Required {
				return basesession.ArtifactPin{}, errors.New(
					"workflow agent required model contribution is unavailable",
				)
			}
			continue
		}
		model, pinErr := contributionruntime.PinArtifactRef(
			ctx,
			a.artifacts,
			*occurrence.Target.Artifact,
		)
		if pinErr != nil {
			return basesession.ArtifactPin{}, pinErr
		}
		return model, nil
	}
	return basesession.ArtifactPin{}, fmt.Errorf(
		"%w: %s",
		ErrAgentModelUnavailable,
		"workflow agent target has no selected model capability",
	)
}

func (a *ModelAgentInvocationAdapter) PrepareWorkflowModelCallInvocation(
	ctx context.Context,
	model basesession.ArtifactPin,
	defaults basesession.InvocationDefaults,
) (basesession.PreparedContributionPlan, error) {
	selection := model.Selection()
	value, err := a.contributions.Prepare(
		ctx,
		contributionruntime.Request{
			Model:         &selection,
			SpecificOwner: basesession.ConfigurationOwnerInvocation,
			Defaults:      &defaults,
		},
	)
	if err != nil {
		return basesession.PreparedContributionPlan{}, err
	}
	if value.Model == nil || *value.Model != model {
		return basesession.PreparedContributionPlan{}, errors.New(
			"workflow model contribution facts differ from the selected model",
		)
	}
	return value, nil
}

func (a *ModelAgentInvocationAdapter) PrepareWorkflowAgentCallInvocation(
	ctx context.Context,
	agent basesession.ArtifactPin,
	defaults basesession.InvocationDefaults,
) (basesession.PreparedContributionPlan, error) {
	return a.prepareWorkflowAgentCallInvocation(
		ctx,
		agent,
		defaults,
		nil,
	)
}

func (a *ModelAgentInvocationAdapter) PrepareWorkflowAgentCallInvocationWithFallback(
	ctx context.Context,
	agent basesession.ArtifactPin,
	defaults basesession.InvocationDefaults,
	fallback basesession.ArtifactSelection,
) (basesession.PreparedContributionPlan, error) {
	return a.prepareWorkflowAgentCallInvocation(
		ctx,
		agent,
		defaults,
		&fallback,
	)
}

func (a *ModelAgentInvocationAdapter) prepareWorkflowAgentCallInvocation(
	ctx context.Context,
	agent basesession.ArtifactPin,
	defaults basesession.InvocationDefaults,
	fallback *basesession.ArtifactSelection,
) (basesession.PreparedContributionPlan, error) {
	if a == nil || a.contributions == nil {
		return basesession.PreparedContributionPlan{}, errors.New(
			"workflow contribution runtime is unavailable",
		)
	}
	selection := agent.Selection()
	value, err := a.contributions.Prepare(
		ctx,
		contributionruntime.Request{
			Agent:         &selection,
			SpecificOwner: basesession.ConfigurationOwnerInvocation,
			FallbackModel: fallback,
			Defaults:      &defaults,
		},
	)
	if err != nil {
		return basesession.PreparedContributionPlan{}, err
	}
	if value.Agent == nil || *value.Agent != agent {
		return basesession.PreparedContributionPlan{}, errors.New(
			"workflow agent contribution facts differ from the selected agent",
		)
	}

	// An Agent can intentionally contain no Model member. Workflow admission
	// detects this result and retries preparation with the application Model
	// fallback. Do not reject before that fallback boundary can run.
	return value, nil
}

func (a *ModelAgentInvocationAdapter) workflowAgentCapabilities(
	ctx context.Context,
	pin basesession.ArtifactPin,
) ([]agentAPI.AgentCapabilityOccurrence, error) {
	if a == nil || a.agents == nil {
		return nil, errors.New(
			"workflow agent owner model resolver is unavailable",
		)
	}
	ref := contributionruntime.ArtifactRefForPin(pin)
	resolved, err := a.agents.ResolveAgent(ctx, ref)
	if err != nil {
		return nil, err
	}
	if resolved.Agent.Ref != ref ||
		resolved.Agent.Revision != pin.Revision ||
		string(resolved.Agent.DefinitionDigest) != pin.Digest {
		return nil, errors.New(
			"workflow agent changed during owner model resolution",
		)
	}
	return resolved.Capabilities.Occurrences, nil
}

func (a *ModelAgentInvocationAdapter) setDefaultMCPPreparer(
	preparer contributionruntime.MCPContributionPreparer,
) {
	if a != nil && a.contributions != nil {
		a.contributions.SetDefaultMCPPreparer(preparer)
	}
}
