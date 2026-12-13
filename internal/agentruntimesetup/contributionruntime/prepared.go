// Package contributionruntime prepares source-pinned Agent and Workspace
// contributions for BaseSession and Workflow setup. It owns no Runtime state,
// scheduler, provider client, Artifact Store execution API, or native request
// envelope.
package contributionruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/declaration"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
)

const (
	preparedContributionKeySeparator = "\x00"
	canonicalSelectionKeyPrefix      = "artifact:"
	canonicalSelectionSeparator      = ":"
	workspaceInstructionsSuffix      = ":instructions"
	workspaceInstructionPrefix       = "workspace:"
)

// ArtifactReader is the common source-read boundary used by normal Session
// setup and Workflow contribution preparation. It intentionally exposes only
// the ordered Artifact snapshot read needed for identity and pin handling.
type ArtifactReader interface {
	GetMany(
		ctx context.Context,
		refs []artifactModel.ArtifactRef,
	) ([]artifactModel.Artifact, error)
}

// InstructionSkillRenderer is the Skill-domain boundary used during
// contribution preparation to render instruction-mode Skills.
type InstructionSkillRenderer interface {
	Instruction(
		ctx context.Context,
		selection basesession.ArtifactSelection,
	) (string, error)
}

// MCPContributionPreparer is the MCP-domain boundary used during contribution
// preparation to capture immutable MCP prompt context, discovery identity,
// policy, and provider Tool plans.
type MCPContributionPreparer interface {
	PrepareMCPContribution(
		ctx context.Context,
		server basesession.ArtifactPin,
		selection basesession.MCPServerSelection,
		owner basesession.ConfigurationOwner,
	) (basesession.PreparedMCPContribution, error)
}

type Option func(*Preparer)

func WithInstructionSkillRenderer(renderer InstructionSkillRenderer) Option {
	return func(p *Preparer) {
		if p != nil {
			p.skillInstructions = renderer
		}
	}
}

func WithMCPContributionPreparer(preparer MCPContributionPreparer) Option {
	return func(p *Preparer) {
		if p != nil {
			p.mcpPreparer = preparer
		}
	}
}

type Request struct {
	Model     *basesession.ArtifactSelection
	Agent     *basesession.ArtifactSelection
	Workspace *basesession.ArtifactSelection
	// FallbackModel is the application default Model. It is considered only
	// after explicit invocation and Session selections and after the selected
	// Agent has contributed its own Model.
	FallbackModel      *basesession.ArtifactSelection
	WorkspaceOverrides basesession.WorkspaceSelectionOverrides
	Defaults           *basesession.InvocationDefaults
	DefaultsOverride   *basesession.InvocationDefaultsOverride
	SpecificOwner      basesession.ConfigurationOwner
}

type Preparer struct {
	artifacts         ArtifactReader
	agents            *agentAPI.Service
	workspaces        *workspaceAPI.Service
	texts             *textAPI.Service
	skillInstructions InstructionSkillRenderer
	mcpPreparer       MCPContributionPreparer
}

func New(
	artifacts artifact.API,
	agents *agentAPI.Service,
	workspaces *workspaceAPI.Service,
	texts *textAPI.Service,
	options ...Option,
) (*Preparer, error) {
	if artifacts == nil || agents == nil || workspaces == nil || texts == nil {
		return nil, errors.New(
			"prepared contribution dependencies are incomplete",
		)
	}
	preparer := &Preparer{
		artifacts:  artifacts,
		agents:     agents,
		workspaces: workspaces,
		texts:      texts,
	}
	for _, option := range options {
		if option != nil {
			option(preparer)
		}
	}
	return preparer, nil
}

// SetDefaultMCPPreparer installs an MCP contribution preparer only when one
// was not explicitly supplied during construction.
func (p *Preparer) SetDefaultMCPPreparer(preparer MCPContributionPreparer) {
	if p != nil && p.mcpPreparer == nil {
		p.mcpPreparer = preparer
	}
}

func ArtifactRefForSelection(
	selection basesession.ArtifactSelection,
) artifactModel.ArtifactRef {
	return artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(selection.RootID),
		ArtifactID: artifactModel.ArtifactID(selection.ArtifactID),
	}
}

func ArtifactRefForPin(
	pin basesession.ArtifactPin,
) artifactModel.ArtifactRef {
	return artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(pin.RootID),
		ArtifactID: artifactModel.ArtifactID(pin.ArtifactID),
	}
}

// ReadArtifact performs one ordered source snapshot read. It is intentionally
// independent from availability policy. Normal Session setup and Workflow
// admission apply their own availability policy after this shared identity
// boundary returns.
func ReadArtifact(
	ctx context.Context,
	artifacts ArtifactReader,
	ref artifactModel.ArtifactRef,
) (artifactModel.Artifact, error) {
	if artifacts == nil {
		return artifactModel.Artifact{}, errors.New(
			"artifact store reader is unavailable",
		)
	}
	if err := ref.Validate(); err != nil {
		return artifactModel.Artifact{}, err
	}

	values, err := artifacts.GetMany(ctx, []artifactModel.ArtifactRef{ref})
	if err != nil {
		return artifactModel.Artifact{}, err
	}
	if len(values) != 1 || values[0].Ref() != ref {
		return artifactModel.Artifact{}, errors.New(
			"artifact reader returned an unexpected artifact",
		)
	}
	return values[0], nil
}

// PinAvailableArtifact converts one already-read available Artifact into the
// shared immutable pin. Callers that have inspected the Artifact family can
// avoid a second source read before they apply a typed-family constraint.
func PinAvailableArtifact(
	value artifactModel.Artifact,
) (basesession.ArtifactPin, error) {
	if value.ResolvedDefinition == nil ||
		strings.TrimSpace(string(*value.ResolvedDefinition)) == "" ||
		value.State != artifactModel.StateAvailable ||
		!value.Enabled {
		return basesession.ArtifactPin{}, errors.New(
			"selected artifact is unavailable",
		)
	}
	return basesession.ArtifactPin{
		RootID:     string(value.RootID),
		ArtifactID: string(value.ID),
		Revision:   value.Revision,
		Digest:     string(*value.ResolvedDefinition),
	}, nil
}

func PinArtifactRef(
	ctx context.Context,
	artifacts ArtifactReader,
	ref artifactModel.ArtifactRef,
) (basesession.ArtifactPin, error) {
	value, err := ReadArtifact(ctx, artifacts, ref)
	if err != nil {
		return basesession.ArtifactPin{}, err
	}
	return PinAvailableArtifact(value)
}

func PinArtifactSelection(
	ctx context.Context,
	artifacts ArtifactReader,
	selection basesession.ArtifactSelection,
) (basesession.ArtifactPin, error) {
	pin, err := PinArtifactRef(ctx, artifacts, ArtifactRefForSelection(selection))
	if err != nil {
		return basesession.ArtifactPin{}, err
	}
	if err := basesession.CheckArtifactSelectionPin(selection, pin); err != nil {
		return basesession.ArtifactPin{}, err
	}
	return pin, nil
}

func VerifyArtifactPin(
	ctx context.Context,
	artifacts ArtifactReader,
	pin basesession.ArtifactPin,
) error {
	current, err := PinArtifactRef(ctx, artifacts, ArtifactRefForPin(pin))
	if err != nil {
		return err
	}
	if current != pin {
		return errors.New("artifact pin changed since preparation")
	}
	return nil
}

func (p *Preparer) Prepare(
	ctx context.Context,
	request Request,
) (basesession.PreparedContributionPlan, error) {
	if p == nil {
		return basesession.PreparedContributionPlan{}, errors.New(
			"prepared contribution runtime is unavailable",
		)
	}

	specific, hasSpecific, workspaceCleared, err := resolveSpecificDefaults(request)
	if err != nil {
		return basesession.PreparedContributionPlan{}, err
	}
	specificOwner := request.SpecificOwner
	if specificOwner == "" {
		if request.DefaultsOverride != nil && request.Defaults == nil {
			specificOwner = basesession.ConfigurationOwnerInvocation
		} else {
			specificOwner = basesession.ConfigurationOwnerSession
		}
	}
	specificMCPByKey := make(
		map[string]basesession.MCPServerSelection,
		len(specific.MCP),
	)
	handledSpecificMCP := make(map[string]struct{}, len(specific.MCP))
	for _, item := range specific.MCP {
		if isArtifactRemoved(
			specific.CollectionPolicies.MCP,
			basesession.PreparedContributionKindMCP,
			item.Server.RootID,
			item.Server.ArtifactID,
		) {
			continue
		}
		normalized := item
		if normalized.ToolExposure == "" {
			normalized.ToolExposure = basesession.MCPToolExposureAll
		}
		specificMCPByKey[contributionSelectionKey(normalized.Server)] = normalized
	}

	selectedModel := request.Model
	if selectedModel == nil && specific.Model != nil {
		value := *specific.Model
		selectedModel = &value
	}
	selectedAgent := request.Agent
	if selectedAgent == nil && specific.Agent != nil {
		value := *specific.Agent
		selectedAgent = &value
	}

	output := basesession.PreparedContributionPlan{}
	if selectedModel != nil {
		modelPin, modelErr := p.pinSelection(ctx, *selectedModel)
		if modelErr != nil {
			return basesession.PreparedContributionPlan{}, modelErr
		}
		output.Model = &modelPin
		appendContributionOrder(
			&output,
			basesession.PreparedContributionKindModel,
			basesession.PreparedContributionKey(
				basesession.PreparedContributionKindModel,
				modelPin,
			),
			basesession.ConfigurationOwnerModel,
		)
	}

	var inheritedWorkspace *basesession.ArtifactSelection
	allowInheritedWorkspace := !workspaceCleared &&
		request.Workspace == nil &&
		specific.Workspace == nil
	if selectedAgent != nil {
		workspace, err := p.prepareAgent(
			ctx,
			&output,
			*selectedAgent,
			specific.CollectionPolicies,
			specificMCPByKey,
			handledSpecificMCP,
			specificOwner,
			allowInheritedWorkspace,
		)
		if err != nil {
			return basesession.PreparedContributionPlan{}, err
		}
		inheritedWorkspace = workspace
	}
	if output.Model == nil && request.FallbackModel != nil {
		modelPin, modelErr := p.pinSelection(
			ctx,
			*request.FallbackModel,
		)
		if modelErr != nil {
			return basesession.PreparedContributionPlan{}, modelErr
		}
		output.Model = &modelPin
		appendContributionOrder(
			&output,
			basesession.PreparedContributionKindModel,
			basesession.PreparedContributionKey(
				basesession.PreparedContributionKindModel,
				modelPin,
			),
			basesession.ConfigurationOwnerPlatform,
		)
	}

	var workspace *basesession.ArtifactSelection
	switch {
	case specific.Workspace != nil:
		ws := *specific.Workspace
		workspace = &ws
	case request.Workspace != nil && !workspaceCleared:
		ws := *request.Workspace
		workspace = &ws
	case !workspaceCleared:
		workspace = inheritedWorkspace
	}

	workspaceOverrides := request.WorkspaceOverrides
	if hasSpecific {
		workspaceOverrides = specific.WorkspaceOverrides
	}
	if workspace != nil {
		if err := p.prepareWorkspace(
			ctx,
			&output,
			*workspace,
			workspaceOverrides,
			specific.CollectionPolicies,
			specificMCPByKey,
			handledSpecificMCP,
			specificOwner,
		); err != nil {
			return basesession.PreparedContributionPlan{}, err
		}
	}
	if hasSpecific {
		if err := p.applySpecificSelections(
			ctx,
			&output,
			specific,
			specificMCPByKey,
			handledSpecificMCP,
			specificOwner,
		); err != nil {
			return basesession.PreparedContributionPlan{}, err
		}
	}
	if err := output.Validate(); err != nil {
		return basesession.PreparedContributionPlan{}, err
	}
	return output, nil
}

func (p *Preparer) prepareAgent(
	ctx context.Context,
	output *basesession.PreparedContributionPlan,
	selection basesession.ArtifactSelection,
	policies basesession.SessionCollectionPolicies,
	specificMCPByKey map[string]basesession.MCPServerSelection,
	handledSpecificMCP map[string]struct{},
	specificOwner basesession.ConfigurationOwner,
	allowInheritedWorkspace bool,
) (*basesession.ArtifactSelection, error) {
	pin, err := p.pinSelection(ctx, selection)
	if err != nil {
		return nil, err
	}
	ref := ArtifactRefForSelection(selection)
	resolved, err := p.agents.ResolveAgent(ctx, ref)
	if err != nil {
		return nil, err
	}
	if resolved.Agent.Ref != ref ||
		resolved.Agent.Revision != pin.Revision ||
		string(resolved.Agent.DefinitionDigest) != pin.Digest {
		return nil, errors.New("prepared agent changed during contribution preparation")
	}

	output.Agent = &pin
	appendContributionOrder(
		output,
		basesession.PreparedContributionKindAgent,
		basesession.PreparedContributionKey(
			basesession.PreparedContributionKindAgent,
			pin,
		),
		basesession.ConfigurationOwnerAgent,
	)

	var workspace *basesession.ArtifactSelection
	for _, occurrence := range resolved.Capabilities.Occurrences {
		if occurrence.Type == declaration.TypeModel && output.Model != nil {
			continue
		}
		if occurrence.Type == declaration.TypeWorkspace &&
			!allowInheritedWorkspace {
			continue
		}
		if preparedAgentOccurrenceExcluded(
			occurrence,
			policies,
		) {
			continue
		}
		if occurrence.Status != composition.ResolutionAvailable ||
			occurrence.Target == nil {
			if occurrence.Required {
				return nil, errors.New(
					"required agent contribution is unavailable",
				)
			}
			continue
		}
		targetPin, targetErr := p.pinCapabilityTarget(ctx, occurrence.Target)
		if targetErr != nil {
			if occurrence.Required {
				return nil, targetErr
			}
			continue
		}

		switch occurrence.Type {
		case declaration.TypeModel:
			value := targetPin
			output.Model = &value
			appendContributionOrder(
				output,
				basesession.PreparedContributionKindModel,
				basesession.PreparedContributionKey(
					basesession.PreparedContributionKindModel,
					targetPin,
				),
				basesession.ConfigurationOwnerAgent,
			)
			if occurrence.IncludeSystemPrompt != nil {
				value := *occurrence.IncludeSystemPrompt
				output.IncludeModelSystemPrompt = &value
			}

		case declaration.TypeText:
			if policies.SystemInstructions.Mode == basesession.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.SystemInstructions,
					basesession.PreparedContributionKindText,
					targetPin.RootID,
					targetPin.ArtifactID,
				) ||
				isArtifactRemoved(
					policies.InstructionArtifacts,
					basesession.PreparedContributionKindText,
					targetPin.RootID,
					targetPin.ArtifactID,
				) {
				continue
			}
			if err := p.appendText(
				ctx,
				output,
				targetPin,
				basesession.ConfigurationOwnerAgent,
				true,
				false,
			); err != nil {
				if occurrence.Required {
					return nil, err
				}
				continue
			}

		case declaration.TypeTool:
			if policies.ToolSelections.Mode == basesession.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.ToolSelections,
					basesession.PreparedContributionKindTool,
					targetPin.RootID,
					targetPin.ArtifactID,
				) {
				continue
			}
			appendPreparedTool(
				output,
				targetPin,
				nil,
				occurrence.AutoExecute,
				basesession.ConfigurationOwnerAgent,
			)

		case declaration.TypeSkill:
			instructions := occurrence.SkillUseMode == agentAPI.AgentSkillUseModeInstructions
			instructionContent := ""
			if instructions {
				if policies.SystemInstructions.Mode == basesession.CollectionOverrideReplace ||
					isArtifactRemoved(
						policies.SystemInstructions,
						basesession.PreparedContributionKindSkill,
						targetPin.RootID,
						targetPin.ArtifactID,
					) ||
					isArtifactRemoved(
						policies.Skills,
						basesession.PreparedContributionKindSkill,
						targetPin.RootID,
						targetPin.ArtifactID,
					) {
					continue
				}
				if p.skillInstructions == nil {
					if occurrence.Required {
						return nil, errors.New(
							"instruction skill renderer is unavailable",
						)
					}
					continue
				}
				rendered, renderErr := p.skillInstructions.Instruction(
					ctx,
					targetPin.Selection(),
				)
				if renderErr != nil {
					if occurrence.Required {
						return nil, renderErr
					}
					continue
				}
				if strings.TrimSpace(rendered) == "" {
					if occurrence.Required {
						return nil, errors.New(
							"instruction skill rendered no content",
						)
					}
					continue
				}
				instructionContent = rendered
			} else if policies.Skills.Mode == basesession.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.Skills,
					basesession.PreparedContributionKindSkill,
					targetPin.RootID,
					targetPin.ArtifactID,
				) {
				continue
			}
			active := occurrence.SkillUseMode == agentAPI.AgentSkillUseModeActive
			if active &&
				(policies.ActiveSkills.Mode == basesession.CollectionOverrideReplace ||
					isArtifactRemoved(
						policies.ActiveSkills,
						basesession.PreparedContributionKindSkill,
						targetPin.RootID,
						targetPin.ArtifactID,
					)) {
				active = false
			}
			appendPreparedSkill(
				output,
				targetPin,
				!instructions,
				active,
				instructions,
				instructionContent,
				basesession.ConfigurationOwnerAgent,
			)

		case declaration.TypeMCP:
			serverKey := targetPin.RootID + preparedContributionKeySeparator + targetPin.ArtifactID
			if overrideSelection, overridden := specificMCPByKey[serverKey]; overridden {
				overrideSelection.Server = targetPin.Selection()
				if err := p.appendMCP(
					ctx,
					output,
					targetPin,
					overrideSelection,
					specificOwner,
				); err != nil {
					return nil, err
				}
				handledSpecificMCP[serverKey] = struct{}{}
				continue
			}
			if policies.MCP.Mode == basesession.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.MCP,
					basesession.PreparedContributionKindMCP,
					targetPin.RootID,
					targetPin.ArtifactID,
				) {
				continue
			}
			if err := p.appendMCP(
				ctx,
				output,
				targetPin,
				basesession.MCPServerSelection{
					Server:                    targetPin.Selection(),
					IncludeServerInstructions: true,
					ToolExposure:              basesession.MCPToolExposureAll,
				},
				basesession.ConfigurationOwnerAgent,
			); err != nil {
				if occurrence.Required {
					return nil, err
				}
				continue
			}

		case declaration.TypeWorkspace:
			if workspace == nil {
				value := targetPin.Selection()
				workspace = &value
			}
		default:
		}
	}
	return workspace, nil
}

func (p *Preparer) prepareWorkspace(
	ctx context.Context,
	output *basesession.PreparedContributionPlan,
	selection basesession.ArtifactSelection,
	overrides basesession.WorkspaceSelectionOverrides,
	policies basesession.SessionCollectionPolicies,
	specificMCPByKey map[string]basesession.MCPServerSelection,
	handledSpecificMCP map[string]struct{},
	specificOwner basesession.ConfigurationOwner,
) error {
	workspacePin, err := p.pinSelection(ctx, selection)
	if err != nil {
		return err
	}
	workspaceRef := ArtifactRefForSelection(selection)
	capabilities, err := p.workspaces.ResolveWorkspaceCapabilities(
		ctx,
		workspaceRef,
	)
	if err != nil {
		return err
	}

	promptSelections, err := applyArtifactOverrides(
		capabilitySelections(capabilities, declaration.TypeText),
		overrides.Context,
	)
	if err != nil {
		return err
	}
	promptSelections = filterSelectionsByPolicy(
		promptSelections,
		policies.SystemInstructions,
		basesession.PreparedContributionKindText,
	)
	promptSelections = filterSelectionsRemoved(
		promptSelections,
		policies.InstructionArtifacts,
		basesession.PreparedContributionKindText,
	)
	skillSelections, err := applyArtifactOverrides(
		capabilitySelections(capabilities, declaration.TypeSkill),
		overrides.Skills,
	)
	if err != nil {
		return err
	}
	skillSelections = filterSelectionsByPolicy(
		skillSelections,
		policies.Skills,
		basesession.PreparedContributionKindSkill,
	)
	mcpSelections, err := applyMCPOverrides(
		workspaceMCPSelections(capabilities),
		overrides.MCP,
	)
	if err != nil {
		return err
	}
	mcpSelections = filterMCPSelectionsByPolicy(
		mcpSelections,
		policies.MCP,
		specificMCPByKey,
	)

	runtimePlan, err := p.workspaces.ResolveWorkspaceRuntimePlan(
		ctx,
		workspaceRef,
		workspaceAPI.WorkspaceRuntimeSelection{
			PromptArtifacts: contributionRefs(promptSelections),
			SkillArtifacts:  contributionRefs(skillSelections),
			MCPArtifacts:    contributionMCPRefs(mcpSelections),
		},
	)
	if err != nil {
		return err
	}
	if runtimePlan.Workspace.Artifact.Ref() != workspaceRef ||
		runtimePlan.Workspace.Artifact.Revision != workspacePin.Revision ||
		runtimePlan.Workspace.Artifact.ResolvedDefinition == nil ||
		string(*runtimePlan.Workspace.Artifact.ResolvedDefinition) !=
			workspacePin.Digest {
		return errors.New(
			"workspace runtime plan differs from its source-pinned workspace",
		)
	}

	output.Workspace = &workspacePin
	appendContributionOrder(
		output,
		basesession.PreparedContributionKindWorkspace,
		basesession.PreparedContributionKey(
			basesession.PreparedContributionKindWorkspace,
			workspacePin,
		),
		basesession.ConfigurationOwnerWorkspace,
	)
	appendContributionOrder(
		output,
		basesession.PreparedContributionKindWorkspacePrompt,
		basesession.PreparedWorkspacePromptKey(workspacePin),
		basesession.ConfigurationOwnerWorkspace,
	)

	for _, promptSelection := range promptSelections {
		pin, pinErr := p.pinSelection(ctx, promptSelection)
		if pinErr != nil {
			return pinErr
		}
		included := false
		for _, contribution := range runtimePlan.Prompt.Contributions {
			if contribution.Artifact != ArtifactRefForSelection(promptSelection) {
				continue
			}
			if contribution.ArtifactRevision != pin.Revision ||
				string(contribution.DefinitionDigest) != pin.Digest {
				return errors.New(
					"workspace prompt contribution differs from its source pin",
				)
			}
			included = true
			break
		}
		if err := p.appendText(
			ctx,
			output,
			pin,
			basesession.ConfigurationOwnerWorkspace,
			included,
			false,
		); err != nil {
			return err
		}
	}

	for _, skillSelection := range skillSelections {
		pin, pinErr := p.pinSelection(ctx, skillSelection)
		if pinErr != nil {
			return pinErr
		}
		included := false
		for _, skill := range runtimePlan.Skills.Skills {
			if skill.Artifact != ArtifactRefForSelection(skillSelection) {
				continue
			}
			if skill.ArtifactRevision != pin.Revision ||
				string(skill.DefinitionDigest) != pin.Digest {
				return errors.New(
					"workspace skill contribution differs from its source pin",
				)
			}
			included = true
			break
		}
		if included {
			appendPreparedSkill(
				output,
				pin,
				true,
				false,
				false,
				"",
				basesession.ConfigurationOwnerWorkspace,
			)
		}
	}

	for _, mcpSelection := range mcpSelections {
		pin, pinErr := p.pinSelection(ctx, mcpSelection.Server)
		if pinErr != nil {
			return pinErr
		}
		included := false
		for _, server := range runtimePlan.MCPServers.Servers {
			if server.Artifact != ArtifactRefForSelection(mcpSelection.Server) {
				continue
			}
			if server.ArtifactRevision != pin.Revision ||
				string(server.DefinitionDigest) != pin.Digest {
				return errors.New(
					"workspace mcp contribution differs from its source pin",
				)
			}
			included = true
			break
		}
		if included {
			serverKey := pin.RootID + preparedContributionKeySeparator + pin.ArtifactID
			owner := basesession.ConfigurationOwnerWorkspace
			if overrideSelection, overridden := specificMCPByKey[serverKey]; overridden {
				mcpSelection = overrideSelection
				owner = specificOwner
				handledSpecificMCP[serverKey] = struct{}{}
			}
			mcpSelection.Server = pin.Selection()
			if err := p.appendMCP(
				ctx,
				output,
				pin,
				mcpSelection,
				owner,
			); err != nil {
				return err
			}
		}
	}

	for _, toolSelection := range capabilitySelections(
		capabilities,
		declaration.TypeTool,
	) {
		if policies.ToolSelections.Mode == basesession.CollectionOverrideReplace ||
			isArtifactRemoved(
				policies.ToolSelections,
				basesession.PreparedContributionKindTool,
				toolSelection.RootID,
				toolSelection.ArtifactID,
			) {
			continue
		}
		pin, pinErr := p.pinSelection(ctx, toolSelection)
		if pinErr != nil {
			return pinErr
		}
		appendPreparedTool(
			output,
			pin,
			nil,
			nil,
			basesession.ConfigurationOwnerWorkspace,
		)
	}

	instructions := runtimePlan.Prompt.Instructions
	if policies.SystemInstructions.Mode == basesession.CollectionOverrideReplace ||
		slices.Contains(
			policies.SystemInstructions.Removed,
			basesession.PreparedWorkspacePromptKey(workspacePin),
		) {
		instructions = ""
	}
	if strings.TrimSpace(instructions) != "" {
		output.WorkspaceInstructions = append(
			output.WorkspaceInstructions,
			basesession.Instruction{
				ID: workspaceInstructionPrefix + workspacePin.RootID + canonicalSelectionSeparator +
					workspacePin.ArtifactID + workspaceInstructionsSuffix,
				Content:   instructions,
				Owner:     basesession.ConfigurationOwnerWorkspace,
				SourceKey: basesession.PreparedWorkspacePromptKey(workspacePin),
			},
		)
	}
	if strings.TrimSpace(runtimePlan.Prompt.UserMessage) != "" {
		output.WorkspaceContext = append(
			output.WorkspaceContext,
			runtimePlan.Prompt.UserMessage,
		)
	}
	return nil
}

func (p *Preparer) applySpecificSelections(
	ctx context.Context,
	output *basesession.PreparedContributionPlan,
	specific basesession.InvocationDefaults,
	specificMCPByKey map[string]basesession.MCPServerSelection,
	handledSpecificMCP map[string]struct{},
	specificOwner basesession.ConfigurationOwner,
) error {
	for _, selection := range specific.InstructionArtifacts {
		if isArtifactRemoved(
			specific.CollectionPolicies.InstructionArtifacts,
			basesession.PreparedContributionKindText,
			selection.RootID,
			selection.ArtifactID,
		) {
			continue
		}
		pin, err := p.pinSelection(ctx, selection)
		if err != nil {
			return err
		}
		if err := p.appendText(
			ctx,
			output,
			pin,
			specificOwner,
			true,
			true,
		); err != nil {
			return err
		}
	}

	for _, selection := range basesession.EffectiveInvocationToolSelections(specific) {
		if isArtifactRemoved(
			specific.CollectionPolicies.ToolSelections,
			basesession.PreparedContributionKindTool,
			selection.Artifact.RootID,
			selection.Artifact.ArtifactID,
		) {
			continue
		}
		pin, err := p.pinSelection(ctx, selection.Artifact)
		if err != nil {
			return err
		}
		replaceOrAppendPreparedTool(
			output,
			pin,
			selection.UserArguments,
			selection.AutoExecute,
			specificOwner,
		)
	}

	for _, selection := range specific.Skills {
		if isArtifactRemoved(
			specific.CollectionPolicies.Skills,
			basesession.PreparedContributionKindSkill,
			selection.RootID,
			selection.ArtifactID,
		) {
			continue
		}
		pin, err := p.pinSelection(ctx, selection)
		if err != nil {
			return err
		}
		enableOrAppendPreparedSkill(output, pin, specificOwner)
	}

	for _, selection := range specific.ActiveSkills {
		if isArtifactRemoved(
			specific.CollectionPolicies.ActiveSkills,
			basesession.PreparedContributionKindSkill,
			selection.RootID,
			selection.ArtifactID,
		) {
			continue
		}
		pin, err := p.pinSelection(ctx, selection)
		if err != nil {
			return err
		}
		if !activatePreparedSkill(output, pin) {
			return errors.New("active skill is not part of enabled skills")
		}
	}

	for _, selection := range specific.MCP {
		key := contributionSelectionKey(selection.Server)
		normalized, ok := specificMCPByKey[key]
		if !ok {
			continue
		}
		if _, alreadyHandled := handledSpecificMCP[key]; alreadyHandled {
			continue
		}
		pin, err := p.pinSelection(ctx, normalized.Server)
		if err != nil {
			return err
		}
		normalized.Server = pin.Selection()
		if err := p.appendMCP(
			ctx,
			output,
			pin,
			normalized,
			specificOwner,
		); err != nil {
			return err
		}
		handledSpecificMCP[key] = struct{}{}
	}
	return nil
}

func (p *Preparer) appendText(
	ctx context.Context,
	output *basesession.PreparedContributionPlan,
	pin basesession.ArtifactPin,
	owner basesession.ConfigurationOwner,
	included bool,
	requireInstructionsInsert bool,
) error {
	replaceIndex := -1
	for index := range output.Texts {
		current := &output.Texts[index]
		if current.Artifact.RootID == pin.RootID &&
			current.Artifact.ArtifactID == pin.ArtifactID {
			if current.Artifact != pin {
				return errors.New("text contribution differs from its source pin")
			}
			if requireInstructionsInsert &&
				current.Insert != basesession.PreparedTextInsertInstructions {
				return fmt.Errorf(
					"instruction artifact %q does not insert instructions",
					pin.ArtifactID,
				)
			}
			if included &&
				(!current.Included ||
					contributionOwnerRank(owner) >
						contributionOwnerRank(current.Owner)) {
				replaceIndex = index
				break
			}
			return nil
		}
	}

	value := basesession.PreparedTextContribution{
		Artifact: pin,
		Owner:    owner,
		Included: included,
	}
	if included {
		ref := ArtifactRefForPin(pin)
		materialized, err := p.texts.Materialize(ctx, ref)
		if err != nil {
			return err
		}
		if materialized.Artifact != ref ||
			materialized.ArtifactRevision != pin.Revision ||
			string(materialized.DefinitionDigest) != pin.Digest {
			return errors.New(
				"text contribution differs from its source pin",
			)
		}
		insert, err := preparedTextInsert(string(materialized.Insert))
		if err != nil {
			return err
		}
		if requireInstructionsInsert &&
			insert != basesession.PreparedTextInsertInstructions {
			return fmt.Errorf(
				"instruction artifact %q does not insert instructions",
				pin.ArtifactID,
			)
		}
		value.Insert = insert
		value.Content = materialized.Content
		value.Label = string(materialized.Name)
	} else {
		value.Insert = basesession.PreparedTextInsertInstructions
	}
	if replaceIndex >= 0 {
		output.Texts[replaceIndex] = value
		replaceContributionOrder(
			output,
			basesession.PreparedContributionKindText,
			basesession.PreparedContributionKey(
				basesession.PreparedContributionKindText,
				pin,
			),
			owner,
		)
		return nil
	}
	output.Texts = append(output.Texts, value)
	appendContributionOrder(
		output,
		basesession.PreparedContributionKindText,
		basesession.PreparedContributionKey(
			basesession.PreparedContributionKindText,
			pin,
		),
		owner,
	)
	return nil
}

func (p *Preparer) pinCapabilityTarget(
	ctx context.Context,
	target *composition.CapabilityTarget,
) (basesession.ArtifactPin, error) {
	if target == nil ||
		target.Form != composition.TargetFormArtifact ||
		target.Artifact == nil {
		return basesession.ArtifactPin{}, errors.New(
			"prepared contribution target is not artifact-backed",
		)
	}
	return PinArtifactRef(ctx, p.artifacts, *target.Artifact)
}

func (p *Preparer) pinSelection(
	ctx context.Context,
	selection basesession.ArtifactSelection,
) (basesession.ArtifactPin, error) {
	return PinArtifactSelection(ctx, p.artifacts, selection)
}

func appendPreparedTool(
	output *basesession.PreparedContributionPlan,
	pin basesession.ArtifactPin,
	userArguments jsonutil.CanonicalValue,
	autoExecute *bool,
	owner basesession.ConfigurationOwner,
) {
	for _, current := range output.Tools {
		if current.Artifact.RootID == pin.RootID &&
			current.Artifact.ArtifactID == pin.ArtifactID {
			if contributionOwnerRank(owner) > contributionOwnerRank(current.Owner) {
				replaceOrAppendPreparedTool(
					output,
					pin,
					userArguments,
					autoExecute,
					owner,
				)
			}
			return
		}
	}
	var automatic *bool
	if autoExecute != nil {
		value := *autoExecute
		automatic = &value
	}
	output.Tools = append(output.Tools, basesession.PreparedToolContribution{
		Artifact:      pin,
		UserArguments: userArguments.Clone(),
		AutoExecute:   automatic,
		Owner:         owner,
	})
	appendContributionOrder(
		output,
		basesession.PreparedContributionKindTool,
		basesession.PreparedContributionKey(
			basesession.PreparedContributionKindTool,
			pin,
		),
		owner,
	)
}

func replaceOrAppendPreparedTool(
	output *basesession.PreparedContributionPlan,
	pin basesession.ArtifactPin,
	userArguments jsonutil.CanonicalValue,
	autoExecute *bool,
	owner basesession.ConfigurationOwner,
) {
	var automatic *bool
	if autoExecute != nil {
		value := *autoExecute
		automatic = &value
	}
	for index := range output.Tools {
		if output.Tools[index].Artifact.RootID == pin.RootID &&
			output.Tools[index].Artifact.ArtifactID == pin.ArtifactID {
			output.Tools[index] = basesession.PreparedToolContribution{
				Artifact:      pin,
				UserArguments: userArguments.Clone(),
				AutoExecute:   automatic,
				Owner:         owner,
			}
			replaceContributionOrder(
				output,
				basesession.PreparedContributionKindTool,
				basesession.PreparedContributionKey(
					basesession.PreparedContributionKindTool,
					pin,
				),
				owner,
			)
			return
		}
	}
	appendPreparedTool(output, pin, userArguments, automatic, owner)
}

func appendPreparedSkill(
	output *basesession.PreparedContributionPlan,
	pin basesession.ArtifactPin,
	enabled bool,
	active bool,
	instructions bool,
	instructionContent string,
	owner basesession.ConfigurationOwner,
) {
	for index := range output.Skills {
		current := output.Skills[index]
		if current.Artifact.RootID == pin.RootID &&
			current.Artifact.ArtifactID == pin.ArtifactID {
			if contributionOwnerRank(owner) > contributionOwnerRank(current.Owner) {
				output.Skills[index] = basesession.PreparedSkillContribution{
					Artifact:           pin,
					Enabled:            enabled,
					Active:             active,
					Instructions:       instructions,
					InstructionContent: instructionContent,
					Owner:              owner,
				}
				replaceContributionOrder(
					output,
					basesession.PreparedContributionKindSkill,
					basesession.PreparedContributionKey(
						basesession.PreparedContributionKindSkill,
						pin,
					),
					owner,
				)
			}
			return
		}
	}
	output.Skills = append(output.Skills, basesession.PreparedSkillContribution{
		Artifact:           pin,
		Enabled:            enabled,
		Active:             active,
		Instructions:       instructions,
		InstructionContent: instructionContent,
		Owner:              owner,
	})
	appendContributionOrder(
		output,
		basesession.PreparedContributionKindSkill,
		basesession.PreparedContributionKey(
			basesession.PreparedContributionKindSkill,
			pin,
		),
		owner,
	)
}

func enableOrAppendPreparedSkill(
	output *basesession.PreparedContributionPlan,
	pin basesession.ArtifactPin,
	owner basesession.ConfigurationOwner,
) {
	for index := range output.Skills {
		if output.Skills[index].Artifact.RootID != pin.RootID ||
			output.Skills[index].Artifact.ArtifactID != pin.ArtifactID {
			continue
		}
		output.Skills[index].Artifact = pin
		output.Skills[index].Enabled = true
		output.Skills[index].Owner = owner
		replaceContributionOrder(
			output,
			basesession.PreparedContributionKindSkill,
			basesession.PreparedContributionKey(basesession.PreparedContributionKindSkill, pin),
			owner,
		)
		return
	}
	appendPreparedSkill(output, pin, true, false, false, "", owner)
}

func activatePreparedSkill(
	output *basesession.PreparedContributionPlan,
	pin basesession.ArtifactPin,
) bool {
	for index := range output.Skills {
		current := &output.Skills[index]
		if current.Artifact.RootID == pin.RootID &&
			current.Artifact.ArtifactID == pin.ArtifactID &&
			(!current.Instructions || current.Enabled) {
			current.Active = true
			return true
		}
	}
	return false
}

func (p *Preparer) appendMCP(
	ctx context.Context,
	output *basesession.PreparedContributionPlan,
	pin basesession.ArtifactPin,
	selection basesession.MCPServerSelection,
	owner basesession.ConfigurationOwner,
) error {
	replaceIndex := -1
	for index, current := range output.MCP {
		if current.Server.RootID == pin.RootID &&
			current.Server.ArtifactID == pin.ArtifactID {
			if contributionOwnerRank(owner) <= contributionOwnerRank(current.Owner) {
				return nil
			}
			replaceIndex = index
			break
		}
	}
	if p == nil || p.mcpPreparer == nil {
		return errors.New("mcp contribution preparer is unavailable")
	}
	prepared, err := p.mcpPreparer.PrepareMCPContribution(
		ctx,
		pin,
		selection,
		owner,
	)
	if err != nil {
		return err
	}
	if replaceIndex >= 0 {
		output.MCP[replaceIndex] = prepared
		replaceContributionOrder(
			output,
			basesession.PreparedContributionKindMCP,
			basesession.PreparedContributionKey(basesession.PreparedContributionKindMCP, pin),
			owner,
		)
	} else {
		output.MCP = append(output.MCP, prepared)
	}
	appendContributionOrder(
		output,
		basesession.PreparedContributionKindMCP,
		basesession.PreparedContributionKey(
			basesession.PreparedContributionKindMCP,
			pin,
		),
		owner,
	)
	return nil
}

func contributionOwnerRank(value basesession.ConfigurationOwner) int {
	switch value {
	case basesession.ConfigurationOwnerInvocation:
		return 5
	case basesession.ConfigurationOwnerSession:
		return 4
	case basesession.ConfigurationOwnerWorkspace:
		return 3
	case basesession.ConfigurationOwnerAgent:
		return 2
	case basesession.ConfigurationOwnerModel:
		return 1
	default:
		return 0
	}
}

func replaceContributionOrder(
	output *basesession.PreparedContributionPlan,
	kind basesession.PreparedContributionKind,
	key string,
	owner basesession.ConfigurationOwner,
) {
	for index := range output.ContributionOrder {
		if output.ContributionOrder[index].Kind != kind ||
			output.ContributionOrder[index].Key != key {
			continue
		}
		output.ContributionOrder = append(
			output.ContributionOrder[:index],
			output.ContributionOrder[index+1:]...,
		)
		break
	}
	output.ContributionOrder = append(output.ContributionOrder,
		basesession.PreparedContributionOrder{Kind: kind, Key: key, Owner: owner})
}

func appendContributionOrder(
	output *basesession.PreparedContributionPlan,
	kind basesession.PreparedContributionKind,
	key string,
	owner basesession.ConfigurationOwner,
) {
	if output == nil {
		return
	}
	for _, current := range output.ContributionOrder {
		if current.Kind == kind && current.Key == key {
			return
		}
	}
	replaceContributionOrder(output, kind, key, owner)
}

func preparedAgentOccurrenceExcluded(
	occurrence agentAPI.AgentCapabilityOccurrence,
	policies basesession.SessionCollectionPolicies,
) bool {
	if occurrence.Target == nil ||
		occurrence.Target.Form != composition.TargetFormArtifact ||
		occurrence.Target.Artifact == nil {
		return false
	}
	rootID := string(occurrence.Target.Artifact.RootID)
	artifactID := string(occurrence.Target.Artifact.ArtifactID)
	switch occurrence.Type {
	case declaration.TypeText:
		return policies.SystemInstructions.Mode == basesession.CollectionOverrideReplace ||
			policies.InstructionArtifacts.Mode == basesession.CollectionOverrideReplace ||
			isArtifactRemoved(
				policies.SystemInstructions,
				basesession.PreparedContributionKindText,
				rootID,
				artifactID,
			) ||
			isArtifactRemoved(
				policies.InstructionArtifacts,
				basesession.PreparedContributionKindText,
				rootID,
				artifactID,
			)
	case declaration.TypeTool:
		return policies.ToolSelections.Mode == basesession.CollectionOverrideReplace ||
			isArtifactRemoved(
				policies.ToolSelections,
				basesession.PreparedContributionKindTool,
				rootID,
				artifactID,
			)
	case declaration.TypeSkill:
		if occurrence.SkillUseMode == agentAPI.AgentSkillUseModeInstructions {
			return policies.SystemInstructions.Mode == basesession.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.SystemInstructions,
					basesession.PreparedContributionKindSkill,
					rootID,
					artifactID,
				)
		}
		return policies.Skills.Mode == basesession.CollectionOverrideReplace ||
			isArtifactRemoved(policies.Skills, basesession.PreparedContributionKindSkill, rootID, artifactID)
	case declaration.TypeMCP:
		return policies.MCP.Mode == basesession.CollectionOverrideReplace ||
			isArtifactRemoved(policies.MCP, basesession.PreparedContributionKindMCP, rootID, artifactID)
	default:
		return false
	}
}

func capabilitySelections(
	plan composition.CapabilityPlan,
	kind declaration.Type,
) []basesession.ArtifactSelection {
	output := make([]basesession.ArtifactSelection, 0)
	seen := make(map[string]struct{})
	for _, occurrence := range plan.Occurrences {
		if occurrence.Status != composition.ResolutionAvailable ||
			occurrence.Type != kind ||
			occurrence.Target == nil ||
			occurrence.Target.Form != composition.TargetFormArtifact ||
			occurrence.Target.Artifact == nil {
			continue
		}
		value := basesession.ArtifactSelection{
			RootID:     string(occurrence.Target.Artifact.RootID),
			ArtifactID: string(occurrence.Target.Artifact.ArtifactID),
		}
		key := contributionSelectionKey(value)
		if _, duplicate := seen[key]; duplicate {
			continue
		}
		seen[key] = struct{}{}
		output = append(output, value)
	}
	return output
}

func workspaceMCPSelections(
	plan composition.CapabilityPlan,
) []basesession.MCPServerSelection {
	values := capabilitySelections(plan, declaration.TypeMCP)
	output := make([]basesession.MCPServerSelection, 0, len(values))
	for _, value := range values {
		output = append(output, basesession.MCPServerSelection{
			Server:       value,
			ToolExposure: basesession.MCPToolExposureAll,
		})
	}
	return output
}

func applyArtifactOverrides(
	baseline []basesession.ArtifactSelection,
	overrides []basesession.ArtifactOverride,
) ([]basesession.ArtifactSelection, error) {
	output := append([]basesession.ArtifactSelection(nil), baseline...)
	replaced := false
	for _, override := range overrides {
		switch override.Mode {
		case basesession.CollectionOverrideInherit:
		case basesession.CollectionOverrideRemove:
			output = removeArtifactSelection(output, override.Key)
		case basesession.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case basesession.CollectionOverrideAdd:
			if override.Value == nil {
				return nil, errors.New("workspace contribution override has no value")
			}
			if !containsArtifactSelection(output, *override.Value) {
				output = append(output, *override.Value)
			}
		default:
			return nil, errors.New("workspace contribution override mode is invalid")
		}
	}
	return output, nil
}

func applyMCPOverrides(
	baseline []basesession.MCPServerSelection,
	overrides []basesession.MCPServerOverride,
) ([]basesession.MCPServerSelection, error) {
	output := append([]basesession.MCPServerSelection(nil), baseline...)
	replaced := false
	for _, override := range overrides {
		switch override.Mode {
		case basesession.CollectionOverrideInherit:
		case basesession.CollectionOverrideRemove:
			output = removeMCPSelection(output, override.Key)
		case basesession.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case basesession.CollectionOverrideAdd:
			if override.Value == nil {
				return nil, errors.New("workspace mcp contribution override has no value")
			}
			if !containsMCPSelection(output, *override.Value) {
				output = append(output, *override.Value)
			}
		default:
			return nil, errors.New("workspace mcp contribution override mode is invalid")
		}
	}
	return output, nil
}

func contributionSelectionKey(value basesession.ArtifactSelection) string {
	return value.RootID + preparedContributionKeySeparator + value.ArtifactID
}

func containsArtifactSelection(
	values []basesession.ArtifactSelection,
	want basesession.ArtifactSelection,
) bool {
	for _, value := range values {
		if contributionSelectionKey(value) == contributionSelectionKey(want) {
			return true
		}
	}
	return false
}

func removeArtifactSelection(
	values []basesession.ArtifactSelection,
	key string,
) []basesession.ArtifactSelection {
	output := make([]basesession.ArtifactSelection, 0, len(values))
	for _, value := range values {
		if key == contributionSelectionKey(value) ||
			key == canonicalSelectionKeyPrefix+value.RootID+canonicalSelectionSeparator+value.ArtifactID {
			continue
		}
		output = append(output, value)
	}
	return output
}

func containsMCPSelection(
	values []basesession.MCPServerSelection,
	want basesession.MCPServerSelection,
) bool {
	for _, value := range values {
		if contributionSelectionKey(value.Server) ==
			contributionSelectionKey(want.Server) {
			return true
		}
	}
	return false
}

func removeMCPSelection(
	values []basesession.MCPServerSelection,
	key string,
) []basesession.MCPServerSelection {
	output := make([]basesession.MCPServerSelection, 0, len(values))
	for _, value := range values {
		if key == contributionSelectionKey(value.Server) ||
			key == canonicalSelectionKeyPrefix+value.Server.RootID+canonicalSelectionSeparator+value.Server.ArtifactID {
			continue
		}
		output = append(output, value)
	}
	return output
}

func contributionRefs(
	values []basesession.ArtifactSelection,
) []artifactModel.ArtifactRef {
	output := make([]artifactModel.ArtifactRef, 0, len(values))
	for _, value := range values {
		output = append(output, ArtifactRefForSelection(value))
	}
	return output
}

func contributionMCPRefs(
	values []basesession.MCPServerSelection,
) []artifactModel.ArtifactRef {
	output := make([]artifactModel.ArtifactRef, 0, len(values))
	for _, value := range values {
		output = append(output, ArtifactRefForSelection(value.Server))
	}
	return output
}

func resolveSpecificDefaults(
	request Request,
) (specific basesession.InvocationDefaults, hasSpecific, worlspaceCleared bool, err error) {
	if request.Defaults == nil && request.DefaultsOverride == nil {
		return basesession.InvocationDefaults{}, false, false, nil
	}

	base := basesession.InvocationDefaults{}
	if request.Defaults != nil {
		base = *request.Defaults
	}
	workspaceCleared := false
	if request.DefaultsOverride != nil {
		workspaceCleared = slices.Contains(
			request.DefaultsOverride.Clear,
			basesession.InvocationDefaultFieldWorkspace,
		)
	}
	resolved, err := basesession.ResolveInvocationDefaults(
		base,
		request.DefaultsOverride,
	)
	if err != nil {
		return basesession.InvocationDefaults{}, false, false, err
	}
	return resolved, true, workspaceCleared, nil
}

func isArtifactRemoved(
	policy basesession.CollectionPolicy,
	kind basesession.PreparedContributionKind,
	rootID string,
	artifactID string,
) bool {
	if len(policy.Removed) == 0 {
		return false
	}
	pin := basesession.ArtifactPin{RootID: rootID, ArtifactID: artifactID}
	rawKey := rootID + preparedContributionKeySeparator + artifactID
	canonicalKey := canonicalSelectionKeyPrefix + rootID + canonicalSelectionSeparator + artifactID
	contributionKey := basesession.PreparedContributionKey(kind, pin)
	for _, removed := range policy.Removed {
		if removed == rawKey || removed == canonicalKey || removed == contributionKey {
			return true
		}
	}
	return false
}

func filterSelectionsByPolicy(
	values []basesession.ArtifactSelection,
	policy basesession.CollectionPolicy,
	kind basesession.PreparedContributionKind,
) []basesession.ArtifactSelection {
	if policy.Mode == basesession.CollectionOverrideReplace {
		return nil
	}
	return filterSelectionsRemoved(values, policy, kind)
}

func filterSelectionsRemoved(
	values []basesession.ArtifactSelection,
	policy basesession.CollectionPolicy,
	kind basesession.PreparedContributionKind,
) []basesession.ArtifactSelection {
	if len(policy.Removed) == 0 {
		return values
	}
	output := make([]basesession.ArtifactSelection, 0, len(values))
	for _, value := range values {
		if !isArtifactRemoved(policy, kind, value.RootID, value.ArtifactID) {
			output = append(output, value)
		}
	}
	return output
}

func filterMCPSelectionsByPolicy(
	values []basesession.MCPServerSelection,
	policy basesession.CollectionPolicy,
	specificMCPByKey map[string]basesession.MCPServerSelection,
) []basesession.MCPServerSelection {
	if policy.Mode == basesession.CollectionOverrideReplace {
		return nil
	}
	output := make([]basesession.MCPServerSelection, 0, len(values))
	for _, value := range values {
		if isArtifactRemoved(
			policy,
			basesession.PreparedContributionKindMCP,
			value.Server.RootID,
			value.Server.ArtifactID,
		) {
			continue
		}
		if override, ok := specificMCPByKey[contributionSelectionKey(value.Server)]; ok {
			value = override
		}
		output = append(output, value)
	}
	return output
}

func preparedTextInsert(
	value string,
) (basesession.PreparedTextInsert, error) {
	switch value {
	case string(basesession.PreparedTextInsertInstructions):
		return basesession.PreparedTextInsertInstructions, nil
	case string(basesession.PreparedTextInsertUserMessage):
		return basesession.PreparedTextInsertUserMessage, nil
	default:
		return "", fmt.Errorf("prepared text insert %q is invalid", value)
	}
}
