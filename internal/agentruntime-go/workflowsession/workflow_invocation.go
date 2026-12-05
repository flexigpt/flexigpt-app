package workflowsession

import (
	"errors"
	"slices"
	"strconv"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	workflowLLMMessagePrefix      = "workflow-llm:"
	workflowLLMMessageInputMidfix = ":input:"
	workflowHandoffIntentPrefix   = "workflow-handoff:"
	workflowPathColonSeparator    = ":"
)

type workflowLLMInvocation struct {
	Defaults           basesession.InvocationDefaults
	Messages           []basesession.ConversationMessage
	CapturedInvocation *basesession.CapturedInvocation
}

func (v WorkflowLLMInvocation) Validate() error {
	if len(v.Messages) == 0 && len(v.MessageSegments) == 0 {
		return errors.New("workflow model or agent invocation requires messages")
	}
	if workflowInvocationOverridesTarget(v.Defaults) {
		return errors.New(
			"workflow model or agent defaults cannot replace the selected target",
		)
	}
	for _, segment := range v.MessageSegments {
		if (len(segment.Messages) == 0) == (segment.Collection == nil) {
			return errors.New("workflow model or agent message segment is invalid")
		}
		if segment.Collection != nil {
			if err := segment.Collection.Validate(); err != nil {
				return err
			}
		}
		for index := range segment.Messages {
			if err := segment.Messages[index].Validate(); err != nil {
				return err
			}
		}
	}
	for _, segment := range v.InstructionSegments {
		if (len(segment.Instructions) == 0) == (segment.Collection == nil) {
			return errors.New("workflow model or agent instruction segment is invalid")
		}
		if segment.Collection != nil {
			if err := segment.Collection.Validate(); err != nil {
				return err
			}
		}
		for index := range segment.Instructions {
			if err := segment.Instructions[index].Validate(); err != nil {
				return err
			}
		}
	}
	for index := range v.Messages {
		if err := v.Messages[index].Validate(); err != nil {
			return err
		}
	}
	for index := range v.Instructions {
		if err := v.Instructions[index].Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (v WorkflowLLMMessage) Validate() error {
	switch v.Role {
	case basesession.MessageRoleSystem,
		basesession.MessageRoleDeveloper,
		basesession.MessageRoleUser,
		basesession.MessageRoleAssistant:
	default:
		return errors.New("workflow model or agent message role is unsupported")
	}
	if v.Text != nil {
		if err := v.Text.Validate(); err != nil {
			return err
		}
	}
	for _, attachment := range v.Attachments {
		if err := attachment.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (v WorkflowLLMInstruction) Validate() error {
	if v.ID != "" {
		if err := validateID("workflow instruction ID", v.ID); err != nil {
			return err
		}
	}
	return v.Content.Validate()
}

func (i *WorkflowInterpreter) captureWorkflowLLMInvocation(
	program WorkflowProgram,
	state WorkflowState,
	template WorkflowLLMInvocation,
) (WorkflowLLMInvocation, error) {
	if err := template.Validate(); err != nil {
		return WorkflowLLMInvocation{}, err
	}
	output := WorkflowLLMInvocation{
		Defaults:        template.Defaults,
		PreparedTargets: template.PreparedTargets,
	}
	messageSegments := template.MessageSegments
	if len(messageSegments) == 0 {
		messageSegments = []WorkflowLLMMessageSegment{{
			Messages: jsonutil.CloneJSONInValue(template.Messages),
		}}
	}
	for _, segment := range messageSegments {
		values := segment.Messages
		if segment.Collection != nil {
			value, err := i.evaluate(*segment.Collection, program, state)
			if err != nil {
				return WorkflowLLMInvocation{}, err
			}
			values, err = decodeWorkflowLLMMessageCollection(value)
			if err != nil {
				return WorkflowLLMInvocation{}, err
			}
		}
		for _, message := range values {
			captured := WorkflowLLMMessage{
				Role:        message.Role,
				Attachments: message.Attachments,
			}
			if message.Text != nil {
				value, err := i.evaluate(*message.Text, program, state)
				if err != nil {
					return WorkflowLLMInvocation{}, err
				}
				captured.Text = &WorkflowValue{
					Kind:    WorkflowValueLiteral,
					Literal: value.Clone(),
				}
			}
			output.Messages = append(output.Messages, captured)
		}
	}
	instructionSegments := template.InstructionSegments
	if len(instructionSegments) == 0 && len(template.Instructions) != 0 {
		instructionSegments = []WorkflowLLMInstructionSegment{{
			Instructions: jsonutil.CloneJSONInValue(template.Instructions),
		}}
	}
	for _, segment := range instructionSegments {
		values := segment.Instructions
		if segment.Collection != nil {
			value, err := i.evaluate(*segment.Collection, program, state)
			if err != nil {
				return WorkflowLLMInvocation{}, err
			}
			values, err = decodeWorkflowLLMInstructionCollection(value)
			if err != nil {
				return WorkflowLLMInvocation{}, err
			}
		}
		for _, instruction := range values {
			value, err := i.evaluate(instruction.Content, program, state)
			if err != nil {
				return WorkflowLLMInvocation{}, err
			}
			output.Instructions = append(output.Instructions, WorkflowLLMInstruction{
				ID:    instruction.ID,
				Label: instruction.Label,
				Content: WorkflowValue{
					Kind:    WorkflowValueLiteral,
					Literal: value.Clone(),
				},
			})
		}
	}
	if err := output.Validate(); err != nil {
		return WorkflowLLMInvocation{}, err
	}
	return output, nil
}

func decodeWorkflowLLMMessageCollection(
	value jsonutil.CanonicalValue,
) ([]WorkflowLLMMessage, error) {
	var values []struct {
		Role        basesession.MessageRole              `json:"role"`
		Text        *string                              `json:"text,omitempty"`
		Attachments []attachmentRuntime.AttachmentHandle `json:"attachments,omitempty"`
	}
	if err := jsonutil.DecodeCanonicalInto(value, &values); err != nil || len(values) == 0 {
		return nil, errors.New("workflow message collection did not produce typed messages")
	}
	output := make([]WorkflowLLMMessage, 0, len(values))
	for _, value := range values {
		message := WorkflowLLMMessage{
			Role:        value.Role,
			Attachments: jsonutil.CloneJSONInValue(value.Attachments),
		}
		if value.Text != nil {
			message.Text = &WorkflowValue{
				Kind:    WorkflowValueLiteral,
				Literal: jsonutil.MustCanonicalValue(*value.Text),
			}
		}
		if err := message.Validate(); err != nil {
			return nil, err
		}
		output = append(output, message)
	}
	return output, nil
}

func decodeWorkflowLLMInstructionCollection(
	value jsonutil.CanonicalValue,
) ([]WorkflowLLMInstruction, error) {
	var values []struct {
		ID      string `json:"id,omitempty"`
		Label   string `json:"label,omitempty"`
		Content string `json:"content"`
	}
	if err := jsonutil.DecodeCanonicalInto(value, &values); err != nil {
		return nil, errors.New("workflow instruction collection did not produce typed instructions")
	}
	output := make([]WorkflowLLMInstruction, 0, len(values))
	for _, value := range values {
		instruction := WorkflowLLMInstruction{
			ID:      value.ID,
			Label:   value.Label,
			Content: WorkflowValue{Kind: WorkflowValueLiteral, Literal: jsonutil.MustCanonicalValue(value.Content)},
		}
		if err := instruction.Validate(); err != nil {
			return nil, err
		}
		output = append(output, instruction)
	}
	return output, nil
}

func (i *WorkflowInterpreter) prepareWorkflowLLMInvocation(
	frame ProgramFrame,
	path string,
	targetName string,
	target WorkflowTarget,
	template WorkflowLLMInvocation,
	program WorkflowProgram,
	state WorkflowState,
) (workflowLLMInvocation, error) {
	captured, err := i.captureWorkflowLLMInvocation(program, state, template)
	if err != nil {
		return workflowLLMInvocation{}, err
	}
	template = captured
	defaults := basesession.InvocationDefaults{}
	if template.Defaults != nil {
		resolved, err := basesession.ResolveInvocationDefaults(
			defaults,
			template.Defaults,
		)
		if err != nil {
			return workflowLLMInvocation{}, err
		}
		defaults = resolved
	}

	prepared, found := template.PreparedTargets[targetName]
	if !found {
		return workflowLLMInvocation{}, errors.New("workflow model or agent invocation has no captured target facts")
	}
	capturedInvocation, mcpContext, err := applyPreparedWorkflowInvocation(
		&defaults,
		target,
		prepared,
	)
	if err != nil {
		return workflowLLMInvocation{}, err
	}

	context := make([]string, 0, len(prepared.WorkspaceContext)+len(mcpContext))
	context = append(context, prepared.WorkspaceContext...)
	context = append(context, mcpContext...)

	messages := make([]basesession.ConversationMessage, 0, len(template.Messages))
	for index := range template.Messages {
		message := template.Messages[index]
		text := ""
		if message.Text != nil {
			text, err = i.stringValue(*message.Text, program, state)
			if err != nil {
				return workflowLLMInvocation{}, err
			}
		}
		messages = append(messages, basesession.ConversationMessage{
			ID: basesession.MessageID(
				workflowLLMMessagePrefix +
					string(frame.ID) +
					workflowPathColonSeparator +
					path +
					workflowLLMMessageInputMidfix +
					strconv.Itoa(index),
			),
			CreatedAt:   state.LogicalTime,
			Role:        message.Role,
			Status:      string(basesession.MessageStatusAccepted),
			Text:        text,
			Attachments: message.Attachments,
		})
	}
	if len(messages) == 0 {
		return workflowLLMInvocation{}, errors.New(
			"workflow model or agent invocation produced no concrete messages",
		)
	}
	messages[len(messages)-1].InjectedContext = context

	for _, instruction := range template.Instructions {
		content, instructionErr := i.stringValue(
			instruction.Content,
			program,
			state,
		)
		if instructionErr != nil {
			return workflowLLMInvocation{}, instructionErr
		}
		defaults.SystemInstructions = append(
			defaults.SystemInstructions,
			basesession.Instruction{
				ID:      instruction.ID,
				Label:   instruction.Label,
				Content: content,
			},
		)
	}

	// The returned messages and captured provider choices become owned by the
	// admitted Base Turn. This function does not mutate their source template.
	messages[len(messages)-1].InjectedContext = context
	return workflowLLMInvocation{
		Defaults:           defaults,
		Messages:           messages,
		CapturedInvocation: capturedInvocation,
	}, nil
}

// applyPreparedWorkflowInvocation transfers captured source contribution
// facts into the BaseSession-owned configuration model. It intentionally does
// not retain Agent or Workspace selections: Base setup must not rebuild those
// mutable source graphs after Workflow admission.
func applyPreparedWorkflowInvocation(
	defaults *basesession.InvocationDefaults,
	target WorkflowTarget,
	prepared PreparedContributionPlan,
) (*basesession.CapturedInvocation, []string, error) {
	if defaults == nil || prepared.Model == nil {
		return nil, nil, errors.New("workflow invocation has no prepared model")
	}
	if err := prepared.Validate(); err != nil {
		return nil, nil, err
	}

	switch target.Kind {
	case WorkflowTargetModel:
		if target.Artifact == nil || *target.Artifact != *prepared.Model {
			return nil, nil, errors.New("prepared model differs from workflow target")
		}
	case WorkflowTargetAgent:
		if target.Artifact == nil ||
			prepared.Agent == nil ||
			*target.Artifact != *prepared.Agent {
			return nil, nil, errors.New("prepared agent differs from workflow target")
		}
	default:
		return nil, nil, errors.New("prepared workflow invocation has another target kind")
	}

	model := prepared.Model.Selection()
	defaults.Model = &model
	defaults.Agent = nil
	defaults.Workspace = nil
	defaults.WorkspaceOverrides = basesession.WorkspaceSelectionOverrides{}
	defaults.InstructionArtifacts = nil

	if prepared.IncludeModelSystemPrompt != nil &&
		!*prepared.IncludeModelSystemPrompt {
		defaults.ModelOverrides = basesession.MergeModelDefaultsOverride(
			defaults.ModelOverrides,
			basesession.ModelDefaultsOverride{
				Clear: []basesession.ModelDefaultField{
					basesession.ModelDefaultFieldSystemPrompt,
				},
			},
		)
	}

	for _, text := range prepared.Texts {
		if !text.Included ||
			text.Insert != TextDispatchInsertInstructions ||
			text.Content == "" {
			continue
		}
		defaults.SystemInstructions = append(
			defaults.SystemInstructions,
			basesession.Instruction{
				ID:      "workflow-text:" + text.Artifact.RootID + ":" + text.Artifact.ArtifactID,
				Label:   text.Label,
				Content: text.Content,
				Owner:   text.Owner,
			},
		)
	}
	for _, skill := range prepared.Skills {
		selection := skill.Artifact.Selection()
		if skill.Instructions && skill.InstructionContent != "" {
			defaults.SystemInstructions = append(
				defaults.SystemInstructions,
				basesession.Instruction{
					ID:      "workflow-skill:" + skill.Artifact.RootID + ":" + skill.Artifact.ArtifactID,
					Content: skill.InstructionContent,
					Owner:   skill.Owner,
				},
			)
			continue
		}
		if skill.Enabled {
			defaults.Skills = append(defaults.Skills, selection)
		}
		if skill.Active {
			defaults.ActiveSkills = append(defaults.ActiveSkills, selection)
		}
	}
	for _, tool := range prepared.Tools {
		defaults.ToolSelections = append(
			defaults.ToolSelections,
			basesession.ToolSelection{
				Artifact:      tool.Artifact.Selection(),
				UserArguments: tool.UserArguments,
				AutoExecute:   tool.AutoExecute,
			},
		)
	}

	captured := &basesession.CapturedInvocation{}
	mcpContext := make([]string, 0)
	for _, mcp := range prepared.MCP {
		if mcp.Prepared {
			captured.ToolChoices = append(captured.ToolChoices, mcp.PreparedTools...)
			mcpContext = append(mcpContext, mcp.Context...)
			continue
		}
		defaults.MCP = append(defaults.MCP, basesession.MCPServerSelection{
			Server:                    mcp.Server.Selection(),
			IncludeServerInstructions: mcp.IncludeServerInstructions,
			ToolExposure:              mcp.ToolExposure,
			SelectedTools:             mcp.Tools,
			Resources:                 mcp.Resources,
			ResourceTemplates:         mcp.ResourceTemplates,
			Prompts:                   mcp.Prompts,
		})
	}
	defaults.SystemInstructions = append(defaults.SystemInstructions, prepared.WorkspaceInstructions...)
	if len(captured.ToolChoices) == 0 {
		captured = nil
	}
	return captured, mcpContext, nil
}

func workflowInvocationOverridesTarget(
	value *basesession.InvocationDefaultsOverride,
) bool {
	if value == nil {
		return false
	}
	if value.Model != nil || value.Agent != nil {
		return true
	}
	return slices.Contains(value.Clear, basesession.InvocationDefaultFieldModel) ||
		slices.Contains(value.Clear, basesession.InvocationDefaultFieldAgent)
}

func (i *WorkflowInterpreter) invokeWorkflowLLMTarget(
	frame ProgramFrame,
	execution Execution,
	state WorkflowState,
	program WorkflowProgram,
	path string,
	step WorkflowStep,
	targetName string,
	target WorkflowTarget,
	call WorkflowCall,
	effect EffectContract,
	handoff *ConversationHandoffIntent,
	ports []PortPlan,
	budget *ExecutionBudget,
	providerTool *ProviderManagedToolChoice,
) (ProgramTransition, error) {
	if call.LLMInvocation == nil {
		return workflowFailure(
			state,
			"workflow_invocation_input_invalid",
			"workflow model or agent target requires a typed invocation",
		)
	}
	invocation, err := i.prepareWorkflowLLMInvocation(
		frame,
		path,
		targetName,
		target,
		*call.LLMInvocation,
		program,
		state,
	)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_invocation_input_invalid",
			err.Error(),
		)
	}

	if target.Kind != WorkflowTargetModel && target.Kind != WorkflowTargetAgent {
		return workflowFailure(
			state,
			"workflow_target_invalid",
			"workflow target is not model or agent",
		)
	}
	if providerTool != nil {
		invocation.Defaults.ToolSelections = append(
			invocation.Defaults.ToolSelections,
			basesession.ToolSelection{
				Artifact:      providerTool.Artifact.Selection(),
				UserArguments: providerTool.Configuration.Clone(),
			},
		)
	}
	if len(invocation.Messages) == 0 {
		return workflowFailure(
			state,
			"workflow_invocation_prepare_failed",
			"workflow model or agent invocation has no message payload",
		)
	}

	policy := basesession.TurnExecutionPolicy{
		Mode: basesession.TurnExecutionModeSingleModel,
	}
	if target.Kind == WorkflowTargetAgent {
		policy.Mode = basesession.TurnExecutionModeAgent
	}
	return i.workflowStepWork(
		program,
		state,
		path,
		WorkItemIntent{
			ProgramPath: path,
			Type:        WorkItemTypeBaseTurn,
			Automatic:   true,
			Effect:      effect,
			Budget:      cloneBudget(budget),
			Ports:       clonePortPlans(ports),
			Input: WorkItemPayload{BaseTurn: &BaseTurnWork{
				Policy:             policy,
				Defaults:           basesession.SessionConfigurationFromInvocationDefaults(invocation.Defaults),
				CapturedInvocation: invocation.CapturedInvocation,
				History:            invocation.Messages[:len(invocation.Messages)-1],
				Current:            invocation.Messages[len(invocation.Messages)-1],
				Handoff:            handoff,
			}},
		},
	)
}

func (i *WorkflowInterpreter) handoffWorkflowAgentTarget(
	frame ProgramFrame,
	execution Execution,
	program WorkflowProgram,
	state WorkflowState,
	path string,
	step WorkflowStep,
	targetName string,
	target WorkflowTarget,
	call WorkflowCall,
	effect EffectContract,
	ports []PortPlan,
	budget *ExecutionBudget,
) (ProgramTransition, error) {
	if target.Kind != WorkflowTargetAgent || target.Artifact == nil {
		return workflowFailure(
			state,
			"workflow_handoff_invalid",
			"workflow handoff requires an agent target",
		)
	}
	if call.Conversation == nil {
		return workflowFailure(
			state,
			"workflow_handoff_invalid",
			"workflow handoff requires a conversation",
		)
	}

	conversationID, err := i.stringValue(
		*call.Conversation,
		program,
		state,
	)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_handoff_invalid",
			err.Error(),
		)
	}

	owner := ""
	if call.Ownership != nil {
		owner, err = i.stringValue(
			call.Ownership.Owner,
			program,
			state,
		)
		if err != nil {
			return workflowFailure(
				state,
				"workflow_handoff_invalid",
				err.Error(),
			)
		}
	}

	targetAgent := *target.Artifact
	return i.invokeWorkflowLLMTarget(
		frame,
		execution,
		state,
		program,
		path,
		step,
		targetName,
		target,
		call,
		effect,
		&ConversationHandoffIntent{
			ID:                  workflowHandoffIntentPrefix + string(frame.ID) + workflowPathColonSeparator + path,
			ConversationID:      conversationID,
			Owner:               owner,
			TargetAgent:         targetAgent,
			RestoreOnCompletion: call.OnCompletion != WorkflowHandoffCompletionRetain,
		},
		ports,
		budget,
		nil,
	)
}
