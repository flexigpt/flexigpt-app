// Package contributionruntime prepares source-pinned Agent and Workspace
// contributions for Session V3 and Workflow setup. It owns no Runtime state,
// scheduler, provider client, Artifact Store execution API, or native request
// envelope.
package contributionruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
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

// InstructionSkillRenderer is the Skill-domain boundary used during
// contribution preparation to render instruction-mode Skills.
type InstructionSkillRenderer interface {
	Instruction(
		ctx context.Context,
		selection workflowsessionRuntime.ArtifactSelection,
	) (string, error)
}

// MCPContributionPreparer is the MCP-domain boundary used during contribution
// preparation to capture immutable MCP prompt context, discovery identity,
// policy, and provider Tool plans.
type MCPContributionPreparer interface {
	PrepareWorkflowMCPContribution(
		ctx context.Context,
		server workflowsessionRuntime.ArtifactPin,
		selection workflowsessionRuntime.MCPServerSelection,
		owner workflowsessionRuntime.ConfigurationOwner,
	) (workflowsessionRuntime.WorkflowPreparedMCP, error)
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
	Model              *workflowsessionRuntime.ArtifactSelection
	Agent              *workflowsessionRuntime.ArtifactSelection
	Workspace          *workflowsessionRuntime.ArtifactSelection
	WorkspaceOverrides workflowsessionRuntime.WorkspaceSelectionOverrides
	Defaults           *workflowsessionRuntime.SessionDefaults
	DefaultsOverride   *workflowsessionRuntime.SessionDefaultsOverride
	SpecificOwner      workflowsessionRuntime.ConfigurationOwner
}

type Preparer struct {
	artifacts         artifact.API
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
	selection workflowsessionRuntime.ArtifactSelection,
) artifactModel.ArtifactRef {
	return artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(selection.RootID),
		ArtifactID: artifactModel.ArtifactID(selection.ArtifactID),
	}
}

func ArtifactRefForPin(
	pin workflowsessionRuntime.ArtifactPin,
) artifactModel.ArtifactRef {
	return artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(pin.RootID),
		ArtifactID: artifactModel.ArtifactID(pin.ArtifactID),
	}
}

func PinArtifactRef(
	ctx context.Context,
	artifacts artifact.API,
	ref artifactModel.ArtifactRef,
) (workflowsessionRuntime.ArtifactPin, error) {
	if artifacts == nil {
		return workflowsessionRuntime.ArtifactPin{}, errors.New(
			"artifact store reader is unavailable",
		)
	}
	if err := ref.Validate(); err != nil {
		return workflowsessionRuntime.ArtifactPin{}, err
	}
	values, err := artifacts.GetMany(ctx, []artifactModel.ArtifactRef{ref})
	if err != nil {
		return workflowsessionRuntime.ArtifactPin{}, err
	}
	if len(values) != 1 || values[0].Ref() != ref ||
		values[0].ResolvedDefinition == nil ||
		strings.TrimSpace(string(*values[0].ResolvedDefinition)) == "" ||
		values[0].State != artifactModel.StateAvailable ||
		!values[0].Enabled {
		return workflowsessionRuntime.ArtifactPin{}, errors.New(
			"selected artifact is unavailable",
		)
	}
	return workflowsessionRuntime.ArtifactPin{
		RootID:     string(values[0].RootID),
		ArtifactID: string(values[0].ID),
		Revision:   values[0].Revision,
		Digest:     string(*values[0].ResolvedDefinition),
	}, nil
}

func PinArtifactSelection(
	ctx context.Context,
	artifacts artifact.API,
	selection workflowsessionRuntime.ArtifactSelection,
) (workflowsessionRuntime.ArtifactPin, error) {
	pin, err := PinArtifactRef(ctx, artifacts, ArtifactRefForSelection(selection))
	if err != nil {
		return workflowsessionRuntime.ArtifactPin{}, err
	}
	if selection.ExpectedRevision != 0 &&
		selection.ExpectedRevision != pin.Revision {
		return workflowsessionRuntime.ArtifactPin{}, errors.New(
			"selected artifact revision changed",
		)
	}
	if selection.ExpectedDigest != "" &&
		selection.ExpectedDigest != pin.Digest {
		return workflowsessionRuntime.ArtifactPin{}, errors.New(
			"selected artifact definition changed",
		)
	}
	return pin, nil
}

func VerifyArtifactPin(
	ctx context.Context,
	artifacts artifact.API,
	pin workflowsessionRuntime.ArtifactPin,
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
) (workflowsessionRuntime.PreparedContributionPlan, error) {
	if p == nil {
		return workflowsessionRuntime.PreparedContributionPlan{}, errors.New(
			"prepared contribution runtime is unavailable",
		)
	}

	specific, hasSpecific, workspaceCleared, err := resolveSpecificDefaults(request)
	if err != nil {
		return workflowsessionRuntime.PreparedContributionPlan{}, err
	}
	specificOwner := request.SpecificOwner
	if specificOwner == "" {
		if request.DefaultsOverride != nil && request.Defaults == nil {
			specificOwner = workflowsessionRuntime.ConfigurationOwnerInvocation
		} else {
			specificOwner = workflowsessionRuntime.ConfigurationOwnerSession
		}
	}
	specificMCPByKey := make(
		map[string]workflowsessionRuntime.MCPServerSelection,
		len(specific.MCP),
	)
	handledSpecificMCP := make(map[string]struct{}, len(specific.MCP))
	for _, item := range specific.MCP {
		if isArtifactRemoved(
			specific.CollectionPolicies.MCP,
			workflowsessionRuntime.PreparedContributionKindMCP,
			item.Server.RootID,
			item.Server.ArtifactID,
		) {
			continue
		}
		normalized := jsonutil.CloneJSONInValue(item)
		if normalized.ToolExposure == "" {
			normalized.ToolExposure = workflowsessionRuntime.MCPToolExposureAll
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

	output := workflowsessionRuntime.PreparedContributionPlan{}
	if selectedModel != nil {
		modelPin, modelErr := p.pinSelection(ctx, *selectedModel)
		if modelErr != nil {
			return workflowsessionRuntime.PreparedContributionPlan{}, modelErr
		}
		output.Model = &modelPin
		appendContributionOrder(
			&output,
			workflowsessionRuntime.PreparedContributionKindModel,
			workflowsessionRuntime.PreparedContributionKey(
				workflowsessionRuntime.PreparedContributionKindModel,
				modelPin,
			),
			workflowsessionRuntime.ConfigurationOwnerModel,
		)
	}

	var inheritedWorkspace *workflowsessionRuntime.ArtifactSelection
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
			return workflowsessionRuntime.PreparedContributionPlan{}, err
		}
		inheritedWorkspace = workspace
	}

	var workspace *workflowsessionRuntime.ArtifactSelection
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
			return workflowsessionRuntime.PreparedContributionPlan{}, err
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
			return workflowsessionRuntime.PreparedContributionPlan{}, err
		}
	}
	//nolint:gocritic // If else ok.
	if output.Agent != nil {
		output.OwnerProvenance = workflowsessionRuntime.ConfigurationOwnerAgent
	} else if output.Workspace != nil {
		output.OwnerProvenance = workflowsessionRuntime.ConfigurationOwnerWorkspace
	} else if output.Model != nil {
		output.OwnerProvenance = workflowsessionRuntime.ConfigurationOwnerModel
	}
	if err := output.Validate(); err != nil {
		return workflowsessionRuntime.PreparedContributionPlan{}, err
	}
	return output, nil
}

func (p *Preparer) prepareAgent(
	ctx context.Context,
	output *workflowsessionRuntime.PreparedContributionPlan,
	selection workflowsessionRuntime.ArtifactSelection,
	policies workflowsessionRuntime.SessionCollectionPolicies,
	specificMCPByKey map[string]workflowsessionRuntime.MCPServerSelection,
	handledSpecificMCP map[string]struct{},
	specificOwner workflowsessionRuntime.ConfigurationOwner,
	allowInheritedWorkspace bool,
) (*workflowsessionRuntime.ArtifactSelection, error) {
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
		workflowsessionRuntime.PreparedContributionKindAgent,
		workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindAgent,
			pin,
		),
		workflowsessionRuntime.ConfigurationOwnerAgent,
	)

	var workspace *workflowsessionRuntime.ArtifactSelection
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
				workflowsessionRuntime.PreparedContributionKindModel,
				workflowsessionRuntime.PreparedContributionKey(
					workflowsessionRuntime.PreparedContributionKindModel,
					targetPin,
				),
				workflowsessionRuntime.ConfigurationOwnerAgent,
			)
			if occurrence.IncludeSystemPrompt != nil {
				value := *occurrence.IncludeSystemPrompt
				output.IncludeModelSystemPrompt = &value
			}

		case declaration.TypeText:
			if policies.SystemInstructions.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.SystemInstructions,
					workflowsessionRuntime.PreparedContributionKindText,
					targetPin.RootID,
					targetPin.ArtifactID,
				) ||
				isArtifactRemoved(
					policies.InstructionArtifacts,
					workflowsessionRuntime.PreparedContributionKindText,
					targetPin.RootID,
					targetPin.ArtifactID,
				) {
				continue
			}
			if err := p.appendText(
				ctx,
				output,
				targetPin,
				workflowsessionRuntime.ConfigurationOwnerAgent,
				true,
				false,
			); err != nil {
				if occurrence.Required {
					return nil, err
				}
				continue
			}

		case declaration.TypeTool:
			if policies.ToolSelections.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.ToolSelections,
					workflowsessionRuntime.PreparedContributionKindTool,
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
				workflowsessionRuntime.ConfigurationOwnerAgent,
			)

		case declaration.TypeSkill:
			instructions := occurrence.SkillUseMode == agentAPI.AgentSkillUseModeInstructions
			instructionContent := ""
			if instructions {
				if policies.SystemInstructions.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
					isArtifactRemoved(
						policies.SystemInstructions,
						workflowsessionRuntime.PreparedContributionKindSkill,
						targetPin.RootID,
						targetPin.ArtifactID,
					) ||
					isArtifactRemoved(
						policies.Skills,
						workflowsessionRuntime.PreparedContributionKindSkill,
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
			} else if policies.Skills.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.Skills,
					workflowsessionRuntime.PreparedContributionKindSkill,
					targetPin.RootID,
					targetPin.ArtifactID,
				) {
				continue
			}
			active := occurrence.SkillUseMode == agentAPI.AgentSkillUseModeActive
			if active &&
				(policies.ActiveSkills.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
					isArtifactRemoved(
						policies.ActiveSkills,
						workflowsessionRuntime.PreparedContributionKindSkill,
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
				workflowsessionRuntime.ConfigurationOwnerAgent,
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
			if policies.MCP.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.MCP,
					workflowsessionRuntime.PreparedContributionKindMCP,
					targetPin.RootID,
					targetPin.ArtifactID,
				) {
				continue
			}
			if err := p.appendMCP(
				ctx,
				output,
				targetPin,
				workflowsessionRuntime.MCPServerSelection{
					Server:                    targetPin.Selection(),
					IncludeServerInstructions: true,
					ToolExposure:              workflowsessionRuntime.MCPToolExposureAll,
				},
				workflowsessionRuntime.ConfigurationOwnerAgent,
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
	output *workflowsessionRuntime.PreparedContributionPlan,
	selection workflowsessionRuntime.ArtifactSelection,
	overrides workflowsessionRuntime.WorkspaceSelectionOverrides,
	policies workflowsessionRuntime.SessionCollectionPolicies,
	specificMCPByKey map[string]workflowsessionRuntime.MCPServerSelection,
	handledSpecificMCP map[string]struct{},
	specificOwner workflowsessionRuntime.ConfigurationOwner,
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
		workflowsessionRuntime.PreparedContributionKindText,
	)
	promptSelections = filterSelectionsRemoved(
		promptSelections,
		policies.InstructionArtifacts,
		workflowsessionRuntime.PreparedContributionKindText,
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
		workflowsessionRuntime.PreparedContributionKindSkill,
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
		workflowsessionRuntime.PreparedContributionKindWorkspace,
		workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindWorkspace,
			workspacePin,
		),
		workflowsessionRuntime.ConfigurationOwnerWorkspace,
	)
	appendContributionOrder(
		output,
		workflowsessionRuntime.PreparedContributionKindWorkspacePrompt,
		workflowsessionRuntime.PreparedWorkspacePromptKey(workspacePin),
		workflowsessionRuntime.ConfigurationOwnerWorkspace,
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
			workflowsessionRuntime.ConfigurationOwnerWorkspace,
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
				workflowsessionRuntime.ConfigurationOwnerWorkspace,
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
			owner := workflowsessionRuntime.ConfigurationOwnerWorkspace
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
		if policies.ToolSelections.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
			isArtifactRemoved(
				policies.ToolSelections,
				workflowsessionRuntime.PreparedContributionKindTool,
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
			workflowsessionRuntime.ConfigurationOwnerWorkspace,
		)
	}

	instructions := runtimePlan.Prompt.Instructions
	if policies.SystemInstructions.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
		slices.Contains(
			policies.SystemInstructions.Removed,
			workflowsessionRuntime.PreparedWorkspacePromptKey(workspacePin),
		) {
		instructions = ""
	}
	prompt := &workflowsessionRuntime.WorkflowPreparedWorkspacePrompt{
		Instructions: instructions,
		UserContext:  runtimePlan.Prompt.UserMessage,
	}
	output.WorkspacePrompt = prompt
	output.WorkspacePromptPrepared = true
	if strings.TrimSpace(prompt.Instructions) != "" {
		output.WorkspaceInstructions = append(
			output.WorkspaceInstructions,
			workflowsessionRuntime.Instruction{
				ID: workspaceInstructionPrefix + workspacePin.RootID + canonicalSelectionSeparator +
					workspacePin.ArtifactID + workspaceInstructionsSuffix,
				Content:   prompt.Instructions,
				Owner:     workflowsessionRuntime.ConfigurationOwnerWorkspace,
				SourceKey: workflowsessionRuntime.PreparedWorkspacePromptKey(workspacePin),
			},
		)
	}
	if strings.TrimSpace(prompt.UserContext) != "" {
		output.WorkspaceContext = append(
			output.WorkspaceContext,
			prompt.UserContext,
		)
	}
	return nil
}

func (p *Preparer) applySpecificSelections(
	ctx context.Context,
	output *workflowsessionRuntime.PreparedContributionPlan,
	specific workflowsessionRuntime.SessionDefaults,
	specificMCPByKey map[string]workflowsessionRuntime.MCPServerSelection,
	handledSpecificMCP map[string]struct{},
	specificOwner workflowsessionRuntime.ConfigurationOwner,
) error {
	for _, selection := range specific.InstructionArtifacts {
		if isArtifactRemoved(
			specific.CollectionPolicies.InstructionArtifacts,
			workflowsessionRuntime.PreparedContributionKindText,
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

	for _, selection := range workflowsessionRuntime.EffectiveToolSelections(specific) {
		if isArtifactRemoved(
			specific.CollectionPolicies.ToolSelections,
			workflowsessionRuntime.PreparedContributionKindTool,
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
			workflowsessionRuntime.PreparedContributionKindSkill,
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
			workflowsessionRuntime.PreparedContributionKindSkill,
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
	output *workflowsessionRuntime.PreparedContributionPlan,
	pin workflowsessionRuntime.ArtifactPin,
	owner workflowsessionRuntime.ConfigurationOwner,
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
				current.Insert != workflowsessionRuntime.TextDispatchInsertInstructions {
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

	value := workflowsessionRuntime.WorkflowPreparedText{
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
			insert != workflowsessionRuntime.TextDispatchInsertInstructions {
			return fmt.Errorf(
				"instruction artifact %q does not insert instructions",
				pin.ArtifactID,
			)
		}
		value.Insert = insert
		value.Content = materialized.Content
		value.Label = string(materialized.Name)
	} else {
		value.Insert = workflowsessionRuntime.TextDispatchInsertInstructions
	}
	if replaceIndex >= 0 {
		output.Texts[replaceIndex] = value
		replaceContributionOrder(
			output,
			workflowsessionRuntime.PreparedContributionKindText,
			workflowsessionRuntime.PreparedContributionKey(
				workflowsessionRuntime.PreparedContributionKindText,
				pin,
			),
			owner,
		)
		return nil
	}
	output.Texts = append(output.Texts, value)
	appendContributionOrder(
		output,
		workflowsessionRuntime.PreparedContributionKindText,
		workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindText,
			pin,
		),
		owner,
	)
	return nil
}

func (p *Preparer) pinCapabilityTarget(
	ctx context.Context,
	target *composition.CapabilityTarget,
) (workflowsessionRuntime.ArtifactPin, error) {
	if target == nil ||
		target.Form != composition.TargetFormArtifact ||
		target.Artifact == nil {
		return workflowsessionRuntime.ArtifactPin{}, errors.New(
			"prepared contribution target is not artifact-backed",
		)
	}
	return PinArtifactRef(ctx, p.artifacts, *target.Artifact)
}

func (p *Preparer) pinSelection(
	ctx context.Context,
	selection workflowsessionRuntime.ArtifactSelection,
) (workflowsessionRuntime.ArtifactPin, error) {
	return PinArtifactSelection(ctx, p.artifacts, selection)
}

func appendPreparedTool(
	output *workflowsessionRuntime.PreparedContributionPlan,
	pin workflowsessionRuntime.ArtifactPin,
	userArguments jsonutil.CanonicalValue,
	autoExecute *bool,
	owner workflowsessionRuntime.ConfigurationOwner,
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
	output.Tools = append(output.Tools, workflowsessionRuntime.WorkflowPreparedTool{
		Artifact:      pin,
		UserArguments: userArguments.Clone(),
		AutoExecute:   automatic,
		Owner:         owner,
	})
	appendContributionOrder(
		output,
		workflowsessionRuntime.PreparedContributionKindTool,
		workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindTool,
			pin,
		),
		owner,
	)
}

func replaceOrAppendPreparedTool(
	output *workflowsessionRuntime.PreparedContributionPlan,
	pin workflowsessionRuntime.ArtifactPin,
	userArguments jsonutil.CanonicalValue,
	autoExecute *bool,
	owner workflowsessionRuntime.ConfigurationOwner,
) {
	var automatic *bool
	if autoExecute != nil {
		value := *autoExecute
		automatic = &value
	}
	for index := range output.Tools {
		if output.Tools[index].Artifact.RootID == pin.RootID &&
			output.Tools[index].Artifact.ArtifactID == pin.ArtifactID {
			output.Tools[index] = workflowsessionRuntime.WorkflowPreparedTool{
				Artifact:      pin,
				UserArguments: userArguments.Clone(),
				AutoExecute:   automatic,
				Owner:         owner,
			}
			replaceContributionOrder(
				output,
				workflowsessionRuntime.PreparedContributionKindTool,
				workflowsessionRuntime.PreparedContributionKey(
					workflowsessionRuntime.PreparedContributionKindTool,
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
	output *workflowsessionRuntime.PreparedContributionPlan,
	pin workflowsessionRuntime.ArtifactPin,
	enabled bool,
	active bool,
	instructions bool,
	instructionContent string,
	owner workflowsessionRuntime.ConfigurationOwner,
) {
	for index := range output.Skills {
		current := output.Skills[index]
		if current.Artifact.RootID == pin.RootID &&
			current.Artifact.ArtifactID == pin.ArtifactID {
			if contributionOwnerRank(owner) > contributionOwnerRank(current.Owner) {
				output.Skills[index] = workflowsessionRuntime.WorkflowPreparedSkill{
					Artifact:           pin,
					Enabled:            enabled,
					Active:             active,
					Instructions:       instructions,
					InstructionContent: instructionContent,
					Owner:              owner,
				}
				replaceContributionOrder(
					output,
					workflowsessionRuntime.PreparedContributionKindSkill,
					workflowsessionRuntime.PreparedContributionKey(
						workflowsessionRuntime.PreparedContributionKindSkill,
						pin,
					),
					owner,
				)
			}
			return
		}
	}
	output.Skills = append(output.Skills, workflowsessionRuntime.WorkflowPreparedSkill{
		Artifact:           pin,
		Enabled:            enabled,
		Active:             active,
		Instructions:       instructions,
		InstructionContent: instructionContent,
		Owner:              owner,
	})
	appendContributionOrder(
		output,
		workflowsessionRuntime.PreparedContributionKindSkill,
		workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindSkill,
			pin,
		),
		owner,
	)
}

func enableOrAppendPreparedSkill(
	output *workflowsessionRuntime.PreparedContributionPlan,
	pin workflowsessionRuntime.ArtifactPin,
	owner workflowsessionRuntime.ConfigurationOwner,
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
			workflowsessionRuntime.PreparedContributionKindSkill,
			workflowsessionRuntime.PreparedContributionKey(workflowsessionRuntime.PreparedContributionKindSkill, pin),
			owner,
		)
		return
	}
	appendPreparedSkill(output, pin, true, false, false, "", owner)
}

func activatePreparedSkill(
	output *workflowsessionRuntime.PreparedContributionPlan,
	pin workflowsessionRuntime.ArtifactPin,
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
	output *workflowsessionRuntime.PreparedContributionPlan,
	pin workflowsessionRuntime.ArtifactPin,
	selection workflowsessionRuntime.MCPServerSelection,
	owner workflowsessionRuntime.ConfigurationOwner,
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
	prepared, err := p.mcpPreparer.PrepareWorkflowMCPContribution(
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
			workflowsessionRuntime.PreparedContributionKindMCP,
			workflowsessionRuntime.PreparedContributionKey(workflowsessionRuntime.PreparedContributionKindMCP, pin),
			owner,
		)
	} else {
		output.MCP = append(output.MCP, prepared)
	}
	appendContributionOrder(
		output,
		workflowsessionRuntime.PreparedContributionKindMCP,
		workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindMCP,
			pin,
		),
		owner,
	)
	return nil
}

func contributionOwnerRank(value workflowsessionRuntime.ConfigurationOwner) int {
	switch value {
	case workflowsessionRuntime.ConfigurationOwnerInvocation:
		return 5
	case workflowsessionRuntime.ConfigurationOwnerSession:
		return 4
	case workflowsessionRuntime.ConfigurationOwnerWorkspace:
		return 3
	case workflowsessionRuntime.ConfigurationOwnerAgent:
		return 2
	case workflowsessionRuntime.ConfigurationOwnerModel:
		return 1
	default:
		return 0
	}
}

func replaceContributionOrder(
	output *workflowsessionRuntime.PreparedContributionPlan,
	kind workflowsessionRuntime.PreparedContributionKind,
	key string,
	owner workflowsessionRuntime.ConfigurationOwner,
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
		workflowsessionRuntime.PreparedContributionOrder{Kind: kind, Key: key, Owner: owner})
}

func appendContributionOrder(
	output *workflowsessionRuntime.PreparedContributionPlan,
	kind workflowsessionRuntime.PreparedContributionKind,
	key string,
	owner workflowsessionRuntime.ConfigurationOwner,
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
	policies workflowsessionRuntime.SessionCollectionPolicies,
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
		return policies.SystemInstructions.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
			policies.InstructionArtifacts.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
			isArtifactRemoved(
				policies.SystemInstructions,
				workflowsessionRuntime.PreparedContributionKindText,
				rootID,
				artifactID,
			) ||
			isArtifactRemoved(
				policies.InstructionArtifacts,
				workflowsessionRuntime.PreparedContributionKindText,
				rootID,
				artifactID,
			)
	case declaration.TypeTool:
		return policies.ToolSelections.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
			isArtifactRemoved(
				policies.ToolSelections,
				workflowsessionRuntime.PreparedContributionKindTool,
				rootID,
				artifactID,
			)
	case declaration.TypeSkill:
		if occurrence.SkillUseMode == agentAPI.AgentSkillUseModeInstructions {
			return policies.SystemInstructions.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
				isArtifactRemoved(
					policies.SystemInstructions,
					workflowsessionRuntime.PreparedContributionKindSkill,
					rootID,
					artifactID,
				)
		}
		return policies.Skills.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
			isArtifactRemoved(policies.Skills, workflowsessionRuntime.PreparedContributionKindSkill, rootID, artifactID)
	case declaration.TypeMCP:
		return policies.MCP.Mode == workflowsessionRuntime.CollectionOverrideReplace ||
			isArtifactRemoved(policies.MCP, workflowsessionRuntime.PreparedContributionKindMCP, rootID, artifactID)
	default:
		return false
	}
}

func capabilitySelections(
	plan composition.CapabilityPlan,
	kind declaration.Type,
) []workflowsessionRuntime.ArtifactSelection {
	output := make([]workflowsessionRuntime.ArtifactSelection, 0)
	seen := make(map[string]struct{})
	for _, occurrence := range plan.Occurrences {
		if occurrence.Status != composition.ResolutionAvailable ||
			occurrence.Type != kind ||
			occurrence.Target == nil ||
			occurrence.Target.Form != composition.TargetFormArtifact ||
			occurrence.Target.Artifact == nil {
			continue
		}
		value := workflowsessionRuntime.ArtifactSelection{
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
) []workflowsessionRuntime.MCPServerSelection {
	values := capabilitySelections(plan, declaration.TypeMCP)
	output := make([]workflowsessionRuntime.MCPServerSelection, 0, len(values))
	for _, value := range values {
		output = append(output, workflowsessionRuntime.MCPServerSelection{
			Server:       value,
			ToolExposure: workflowsessionRuntime.MCPToolExposureAll,
		})
	}
	return output
}

func applyArtifactOverrides(
	baseline []workflowsessionRuntime.ArtifactSelection,
	overrides []workflowsessionRuntime.ArtifactOverride,
) ([]workflowsessionRuntime.ArtifactSelection, error) {
	output := append([]workflowsessionRuntime.ArtifactSelection(nil), baseline...)
	replaced := false
	for _, override := range overrides {
		switch override.Mode {
		case workflowsessionRuntime.CollectionOverrideInherit:
		case workflowsessionRuntime.CollectionOverrideRemove:
			output = removeArtifactSelection(output, override.Key)
		case workflowsessionRuntime.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case workflowsessionRuntime.CollectionOverrideAdd:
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
	baseline []workflowsessionRuntime.MCPServerSelection,
	overrides []workflowsessionRuntime.MCPServerOverride,
) ([]workflowsessionRuntime.MCPServerSelection, error) {
	output := append([]workflowsessionRuntime.MCPServerSelection(nil), baseline...)
	replaced := false
	for _, override := range overrides {
		switch override.Mode {
		case workflowsessionRuntime.CollectionOverrideInherit:
		case workflowsessionRuntime.CollectionOverrideRemove:
			output = removeMCPSelection(output, override.Key)
		case workflowsessionRuntime.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case workflowsessionRuntime.CollectionOverrideAdd:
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

func contributionSelectionKey(value workflowsessionRuntime.ArtifactSelection) string {
	return value.RootID + preparedContributionKeySeparator + value.ArtifactID
}

func containsArtifactSelection(
	values []workflowsessionRuntime.ArtifactSelection,
	want workflowsessionRuntime.ArtifactSelection,
) bool {
	for _, value := range values {
		if contributionSelectionKey(value) == contributionSelectionKey(want) {
			return true
		}
	}
	return false
}

func removeArtifactSelection(
	values []workflowsessionRuntime.ArtifactSelection,
	key string,
) []workflowsessionRuntime.ArtifactSelection {
	output := make([]workflowsessionRuntime.ArtifactSelection, 0, len(values))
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
	values []workflowsessionRuntime.MCPServerSelection,
	want workflowsessionRuntime.MCPServerSelection,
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
	values []workflowsessionRuntime.MCPServerSelection,
	key string,
) []workflowsessionRuntime.MCPServerSelection {
	output := make([]workflowsessionRuntime.MCPServerSelection, 0, len(values))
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
	values []workflowsessionRuntime.ArtifactSelection,
) []artifactModel.ArtifactRef {
	output := make([]artifactModel.ArtifactRef, 0, len(values))
	for _, value := range values {
		output = append(output, ArtifactRefForSelection(value))
	}
	return output
}

func contributionMCPRefs(
	values []workflowsessionRuntime.MCPServerSelection,
) []artifactModel.ArtifactRef {
	output := make([]artifactModel.ArtifactRef, 0, len(values))
	for _, value := range values {
		output = append(output, ArtifactRefForSelection(value.Server))
	}
	return output
}

func resolveSpecificDefaults(
	request Request,
) (specific workflowsessionRuntime.SessionDefaults, hasSpecific, worlspaceCleared bool, err error) {
	if request.Defaults == nil && request.DefaultsOverride == nil {
		return workflowsessionRuntime.SessionDefaults{}, false, false, nil
	}
	base := workflowsessionRuntime.SessionDefaults{}
	if request.Defaults != nil {
		base = jsonutil.CloneJSONInValue(*request.Defaults)
	}
	workspaceCleared := false
	if request.DefaultsOverride != nil {
		workspaceCleared = slices.Contains(
			request.DefaultsOverride.Clear,
			workflowsessionRuntime.SessionDefaultFieldWorkspace,
		)
	}
	resolved, err := workflowsessionRuntime.ResolveSessionInvocationDefaults(
		base,
		request.DefaultsOverride,
	)
	if err != nil {
		return workflowsessionRuntime.SessionDefaults{}, false, false, err
	}
	return resolved, true, workspaceCleared, nil
}

func isArtifactRemoved(
	policy workflowsessionRuntime.CollectionPolicy,
	kind workflowsessionRuntime.PreparedContributionKind,
	rootID string,
	artifactID string,
) bool {
	if len(policy.Removed) == 0 {
		return false
	}
	pin := workflowsessionRuntime.ArtifactPin{RootID: rootID, ArtifactID: artifactID}
	rawKey := rootID + preparedContributionKeySeparator + artifactID
	canonicalKey := canonicalSelectionKeyPrefix + rootID + canonicalSelectionSeparator + artifactID
	contributionKey := workflowsessionRuntime.PreparedContributionKey(kind, pin)
	for _, removed := range policy.Removed {
		if removed == rawKey || removed == canonicalKey || removed == contributionKey {
			return true
		}
	}
	return false
}

func filterSelectionsByPolicy(
	values []workflowsessionRuntime.ArtifactSelection,
	policy workflowsessionRuntime.CollectionPolicy,
	kind workflowsessionRuntime.PreparedContributionKind,
) []workflowsessionRuntime.ArtifactSelection {
	if policy.Mode == workflowsessionRuntime.CollectionOverrideReplace {
		return nil
	}
	return filterSelectionsRemoved(values, policy, kind)
}

func filterSelectionsRemoved(
	values []workflowsessionRuntime.ArtifactSelection,
	policy workflowsessionRuntime.CollectionPolicy,
	kind workflowsessionRuntime.PreparedContributionKind,
) []workflowsessionRuntime.ArtifactSelection {
	if len(policy.Removed) == 0 {
		return values
	}
	output := make([]workflowsessionRuntime.ArtifactSelection, 0, len(values))
	for _, value := range values {
		if !isArtifactRemoved(policy, kind, value.RootID, value.ArtifactID) {
			output = append(output, value)
		}
	}
	return output
}

func filterMCPSelectionsByPolicy(
	values []workflowsessionRuntime.MCPServerSelection,
	policy workflowsessionRuntime.CollectionPolicy,
	specificMCPByKey map[string]workflowsessionRuntime.MCPServerSelection,
) []workflowsessionRuntime.MCPServerSelection {
	if policy.Mode == workflowsessionRuntime.CollectionOverrideReplace {
		return nil
	}
	output := make([]workflowsessionRuntime.MCPServerSelection, 0, len(values))
	for _, value := range values {
		if isArtifactRemoved(
			policy,
			workflowsessionRuntime.PreparedContributionKindMCP,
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
) (workflowsessionRuntime.TextDispatchInsert, error) {
	switch value {
	case string(workflowsessionRuntime.TextDispatchInsertInstructions):
		return workflowsessionRuntime.TextDispatchInsertInstructions, nil
	case string(workflowsessionRuntime.TextDispatchInsertUserMessage):
		return workflowsessionRuntime.TextDispatchInsertUserMessage, nil
	default:
		return "", fmt.Errorf("prepared text insert %q is invalid", value)
	}
}
