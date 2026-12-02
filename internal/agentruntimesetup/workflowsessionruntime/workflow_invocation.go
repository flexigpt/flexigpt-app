package workflowsessionruntime

import (
	"errors"
	"strings"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	preparedWorkspaceInstrPrefix = "workspace:"
	preparedWorkspaceInstrSuffix = ":instructions"
	preparedTextInstrPrefix      = "prepared-text:"
	preparedSkillInstrPrefix     = "prepared-skill:"
	preparedIDSeparator          = ":"
)

// applyPreparedContributionPlan consumes the neutral source-pinned
// contribution contract. It never traverses current Agent or Workspace
// capability graphs. Text, Workspace prompt, instruction Skill, and MCP
// semantic values are consumed directly from captured facts.
func (b *Binder) applyPreparedContributionPlan(
	plan *llmExecutionPlan,
	value workflowsessionRuntime.PreparedContributionPlan,
) error {
	if plan == nil {
		return errors.New("prepared contribution plan is unavailable")
	}
	if err := value.Validate(); err != nil {
		return err
	}

	modelSelectedFromPreparedPlan := false
	modelOwner := workflowsessionRuntime.ConfigurationOwner("")
	if value.Model != nil {
		selection := value.Model.Selection()
		if plan.model == nil {
			plan.model = &selection
			plan.defaults.Model = &selection
			modelSelectedFromPreparedPlan = true
			for _, order := range value.ContributionOrder {
				if order.Kind == workflowsessionRuntime.PreparedContributionKindModel &&
					order.Key == workflowsessionRuntime.PreparedContributionKey(
						workflowsessionRuntime.PreparedContributionKindModel,
						*value.Model,
					) {
					modelOwner = order.Owner
					break
				}
			}
		}
		if err := plan.addArtifact(*value.Model); err != nil {
			return err
		}
	}
	if value.Agent != nil {
		selection := value.Agent.Selection()
		plan.defaults.Agent = &selection
		if err := plan.addArtifact(*value.Agent); err != nil {
			return err
		}
	}
	if value.Workspace != nil {
		selection := value.Workspace.Selection()
		plan.defaults.Workspace = &selection
		if err := plan.addArtifact(*value.Workspace); err != nil {
			return err
		}
	}
	if modelSelectedFromPreparedPlan &&
		modelOwner == workflowsessionRuntime.ConfigurationOwnerAgent {
		plan.agentModelIncludeSystemPrompt = cloneBool(value.IncludeModelSystemPrompt)
	}

	if value.Workspace != nil && !value.WorkspacePromptPrepared {
		return errors.New(
			"prepared workspace has no immutable prompt and context facts",
		)
	}
	if len(value.ContributionOrder) == 0 &&
		(value.Model != nil || value.Agent != nil || value.Workspace != nil ||
			len(value.Texts) != 0 || len(value.Tools) != 0 ||
			len(value.Skills) != 0 || len(value.MCP) != 0) {
		return errors.New("prepared contribution plan has no contribution order")
	}

	texts := make(map[string]workflowsessionRuntime.WorkflowPreparedText, len(value.Texts))
	for _, prepared := range value.Texts {
		texts[workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindText,
			prepared.Artifact,
		)] = prepared
	}
	tools := make(map[string]workflowsessionRuntime.WorkflowPreparedTool, len(value.Tools))
	for _, prepared := range value.Tools {
		tools[workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindTool,
			prepared.Artifact,
		)] = prepared
	}
	skills := make(map[string]workflowsessionRuntime.WorkflowPreparedSkill, len(value.Skills))
	for _, prepared := range value.Skills {
		skills[workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindSkill,
			prepared.Artifact,
		)] = prepared
	}
	mcp := make(map[string]workflowsessionRuntime.WorkflowPreparedMCP, len(value.MCP))
	for _, prepared := range value.MCP {
		mcp[workflowsessionRuntime.PreparedContributionKey(
			workflowsessionRuntime.PreparedContributionKindMCP,
			prepared.Server,
		)] = prepared
	}

	appliedWorkspacePrompt := false
	for _, order := range value.ContributionOrder {
		switch order.Kind {
		case workflowsessionRuntime.PreparedContributionKindModel,
			workflowsessionRuntime.PreparedContributionKindAgent,
			workflowsessionRuntime.PreparedContributionKindWorkspace:
			continue

		case workflowsessionRuntime.PreparedContributionKindWorkspacePrompt:
			if appliedWorkspacePrompt || value.Workspace == nil ||
				value.WorkspacePrompt == nil ||
				order.Key != workflowsessionRuntime.PreparedWorkspacePromptKey(
					*value.Workspace,
				) {
				return errors.New("prepared workspace prompt order is invalid")
			}
			appliedWorkspacePrompt = true
			if strings.TrimSpace(value.WorkspacePrompt.Instructions) != "" {
				plan.addInstruction(workflowsessionRuntime.Instruction{
					ID: preparedWorkspaceInstrPrefix + value.Workspace.RootID + preparedIDSeparator +
						value.Workspace.ArtifactID + preparedWorkspaceInstrSuffix,
					Content:   value.WorkspacePrompt.Instructions,
					Owner:     workflowsessionRuntime.ConfigurationOwnerWorkspace,
					SourceKey: order.Key,
				})
			}
			if strings.TrimSpace(value.WorkspacePrompt.UserContext) != "" {
				plan.addContext(value.WorkspacePrompt.UserContext)
			}

		case workflowsessionRuntime.PreparedContributionKindText:
			prepared, found := texts[order.Key]
			if !found {
				return errors.New("prepared text contribution is unavailable")
			}
			if err := plan.addArtifact(prepared.Artifact); err != nil {
				return err
			}
			if !prepared.Included {
				continue
			}
			plan.addText(workflowsessionRuntime.TextDispatchPlan{
				Artifact: prepared.Artifact,
				Insert:   prepared.Insert,
				Content:  prepared.Content,
			})
			workspacePromptOwnsInstructions :=
				value.WorkspacePromptPrepared &&
					prepared.Owner ==
						workflowsessionRuntime.ConfigurationOwnerWorkspace
			if prepared.Insert ==
				workflowsessionRuntime.TextDispatchInsertInstructions &&
				!workspacePromptOwnsInstructions {
				plan.addInstruction(workflowsessionRuntime.Instruction{
					ID: preparedTextInstrPrefix + prepared.Artifact.RootID + preparedIDSeparator +
						prepared.Artifact.ArtifactID,
					Label:     prepared.Label,
					Content:   prepared.Content,
					Owner:     prepared.Owner,
					SourceKey: order.Key,
				})
			}

		case workflowsessionRuntime.PreparedContributionKindTool:
			prepared, found := tools[order.Key]
			if !found {
				return errors.New("prepared tool contribution is unavailable")
			}
			if err := plan.addArtifact(prepared.Artifact); err != nil {
				return err
			}
			selection := prepared.Artifact.Selection()
			plan.defaults.ToolSelections = appendUniqueLLMToolSelection(
				plan.defaults.ToolSelections,
				workflowsessionRuntime.ToolSelection{
					Artifact:      selection,
					UserArguments: prepared.UserArguments.Clone(),
					AutoExecute:   cloneBool(prepared.AutoExecute),
				},
			)

		case workflowsessionRuntime.PreparedContributionKindSkill:
			prepared, found := skills[order.Key]
			if !found {
				return errors.New("prepared skill contribution is unavailable")
			}
			if err := plan.addArtifact(prepared.Artifact); err != nil {
				return err
			}
			selection := prepared.Artifact.Selection()
			if prepared.Instructions {
				if strings.TrimSpace(prepared.InstructionContent) == "" {
					return errors.New(
						"prepared instruction skill has no captured instruction content",
					)
				}
				plan.addInstruction(workflowsessionRuntime.Instruction{
					ID: preparedSkillInstrPrefix + prepared.Artifact.RootID + preparedIDSeparator +
						prepared.Artifact.ArtifactID,
					Label:     prepared.Artifact.ArtifactID,
					Content:   prepared.InstructionContent,
					Owner:     prepared.Owner,
					SourceKey: order.Key,
				})
				if !prepared.Enabled {
					continue
				}
			}
			plan.defaults.Skills = appendUniqueLLMSelection(
				plan.defaults.Skills,
				selection,
			)
			if prepared.Active {
				plan.defaults.ActiveSkills = appendUniqueLLMSelection(
					plan.defaults.ActiveSkills,
					selection,
				)
			}

		case workflowsessionRuntime.PreparedContributionKindMCP:
			prepared, found := mcp[order.Key]
			if !found {
				return errors.New("prepared mcp contribution is unavailable")
			}
			if !prepared.Prepared {
				return errors.New(
					"prepared mcp contribution has no immutable discovery and tool facts",
				)
			}
			if err := plan.addArtifact(prepared.Server); err != nil {
				return err
			}
			plan.defaults.MCP = appendUniqueMCPSelection(
				plan.defaults.MCP,
				workflowsessionRuntime.MCPServerSelection{
					Server:                    prepared.Server.Selection(),
					IncludeServerInstructions: prepared.IncludeServerInstructions,
					ToolExposure:              prepared.ToolExposure,
					SelectedTools:             jsonutil.CloneJSONInValue(prepared.Tools),
					Resources:                 jsonutil.CloneJSONInValue(prepared.Resources),
					ResourceTemplates:         jsonutil.CloneJSONInValue(prepared.ResourceTemplates),
					Prompts:                   jsonutil.CloneJSONInValue(prepared.Prompts),
				},
			)
			plan.setPreparedMCP(prepared)

		default:
			return errors.New("prepared contribution kind is unavailable")
		}
	}
	if value.Workspace != nil && !appliedWorkspacePrompt {
		return errors.New("prepared workspace prompt was not applied in contribution order")
	}
	return nil
}
