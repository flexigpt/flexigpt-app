package workflowsessionruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type llmExecutionPlan struct {
	model                         *workflowsessionRuntime.ArtifactSelection
	defaults                      workflowsessionRuntime.SessionDefaults
	systemInstructions            []workflowsessionRuntime.Instruction
	texts                         []workflowsessionRuntime.TextDispatchPlan
	context                       []string
	artifacts                     []workflowsessionRuntime.ArtifactPin
	activities                    []workflowsessionRuntime.Activity
	agentModelIncludeSystemPrompt *bool
	preparedMCP                   map[string]workflowsessionRuntime.WorkflowPreparedMCP
}

func (p *llmExecutionPlan) setPreparedMCP(
	value workflowsessionRuntime.WorkflowPreparedMCP,
) {
	if p == nil || !value.Prepared {
		return
	}
	if p.preparedMCP == nil {
		p.preparedMCP = make(map[string]workflowsessionRuntime.WorkflowPreparedMCP)
	}
	p.preparedMCP[selectionKey(value.Server.Selection())] = jsonutil.CloneJSONInValue(value)
}

func (p *llmExecutionPlan) applySpecificInstructionPolicy(
	policy workflowsessionRuntime.CollectionPolicy,
) {
	removed := removedCollectionKeys(policy)
	filtered := p.systemInstructions[:0]
	for _, instruction := range p.systemInstructions {
		if collectionMode(policy) == workflowsessionRuntime.CollectionOverrideReplace &&
			(instruction.Owner == workflowsessionRuntime.ConfigurationOwnerAgent ||
				instruction.Owner == workflowsessionRuntime.ConfigurationOwnerWorkspace) {
			continue
		}
		if _, removedValue := removed[instruction.SourceKey]; removedValue {
			continue
		}
		filtered = append(filtered, instruction)
	}
	p.systemInstructions = filtered
}

func (b *Binder) prepareLLMPlan(
	ctx context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) (llmExecutionPlan, error) {
	if b == nil {
		return llmExecutionPlan{}, errors.New("session v3 binder is unavailable")
	}

	payload := request.WorkItem.Input.LLM
	if payload == nil {
		return llmExecutionPlan{}, errors.New("llm payload is missing")
	}

	defaults := jsonutil.CloneJSONInValue(request.Session.Defaults)
	if payload.InvocationDefaults != nil {
		defaults = *payload.InvocationDefaults
	}
	if payload.Model != nil {
		defaults.Model = cloneLLMArtifactSelection(payload.Model)
	}
	if payload.Agent != nil {
		defaults.Agent = cloneLLMArtifactSelection(payload.Agent)
	}

	specificCollections := jsonutil.CloneJSONInValue(defaults)
	defaults.SystemInstructions = nil
	defaults.InstructionArtifacts = nil
	defaults.ToolSelections = nil
	defaults.Skills = nil
	defaults.ActiveSkills = nil
	defaults.MCP = nil

	plan := llmExecutionPlan{defaults: defaults}
	workflowInstructions := append(
		[]workflowsessionRuntime.Instruction(nil),
		payload.SystemInstructions...,
	)

	normalizedMCP, err := normalizeMCPSelections(
		specificCollections.MCP,
	)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	specificCollections.MCP = normalizedMCP

	if payload.PreparedInvocation != nil {
		if err := b.applyPreparedContributionPlan(
			&plan,
			*payload.PreparedInvocation,
		); err != nil {
			return llmExecutionPlan{}, err
		}
		if len(specificCollections.ToolSelections) != 0 {
			plan.defaults.ToolSelections = overlayToolSelections(
				plan.defaults.ToolSelections,
				specificCollections.ToolSelections,
				specificCollections.CollectionPolicies.ToolSelections,
			)
		}
	} else {
		if b.contributions == nil {
			return llmExecutionPlan{}, errors.New(
				"session v3 contribution runtime is unavailable",
			)
		}
		prepared, prepareErr := b.contributions.Prepare(
			ctx,
			contributionruntime.Request{
				Agent:              cloneLLMArtifactSelection(defaults.Agent),
				Workspace:          cloneLLMArtifactSelection(defaults.Workspace),
				WorkspaceOverrides: defaults.WorkspaceOverrides,
				Defaults:           &specificCollections,
				SpecificOwner:      workflowsessionRuntime.ConfigurationOwnerSession,
			},
		)
		if prepareErr != nil {
			return llmExecutionPlan{}, prepareErr
		}
		if err := b.applyPreparedContributionPlan(&plan, prepared); err != nil {
			return llmExecutionPlan{}, err
		}
	}
	plan.defaults.CollectionPolicies = specificCollections.CollectionPolicies
	plan.applySpecificInstructionPolicy(
		specificCollections.CollectionPolicies.SystemInstructions,
	)
	inlineInstructions := overlayInstructions(
		nil,
		specificCollections.SystemInstructions,
		specificCollections.CollectionPolicies.SystemInstructions,
	)
	for _, instruction := range inlineInstructions {
		instruction.Owner = workflowsessionRuntime.ConfigurationOwnerSession
		instruction.SourceKey = instructionKey(instruction)
		plan.addInstruction(instruction)
	}
	plan.defaults.MCP, err = normalizeMCPSelections(plan.defaults.MCP)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	for _, instruction := range workflowInstructions {
		plan.addInstruction(instruction)
	}

	if plan.model == nil {
		return llmExecutionPlan{}, errors.New("no effective model selection is available")
	}
	plan.defaults.Model = cloneLLMArtifactSelection(plan.model)

	var pins []workflowsessionRuntime.ArtifactPin

	plan.defaults.InstructionArtifacts, pins, err = b.pinSelections(
		ctx,
		plan.defaults.InstructionArtifacts,
	)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	for _, pin := range pins {
		if err := plan.addArtifact(pin); err != nil {
			return llmExecutionPlan{}, err
		}
	}

	toolSelections, pins, err := b.pinToolSelections(
		ctx,
		workflowsessionRuntime.EffectiveToolSelections(plan.defaults),
	)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	for _, pin := range pins {
		if err := plan.addArtifact(pin); err != nil {
			return llmExecutionPlan{}, err
		}
	}
	plan.defaults.ToolSelections = toolSelections

	plan.defaults.Skills, pins, err = b.pinSelections(
		ctx,
		plan.defaults.Skills,
	)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	for _, pin := range pins {
		if err := plan.addArtifact(pin); err != nil {
			return llmExecutionPlan{}, err
		}
	}

	plan.defaults.ActiveSkills, pins, err = b.pinSelections(
		ctx,
		plan.defaults.ActiveSkills,
	)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	for _, pin := range pins {
		if err := plan.addArtifact(pin); err != nil {
			return llmExecutionPlan{}, err
		}
	}
	if len(plan.defaults.Skills) != 0 {
		if b.skillTools == nil {
			return llmExecutionPlan{}, errors.New(
				"session v3 skill runtime is unavailable",
			)
		}
		active, activeErr := b.skillTools.EffectiveActiveSelectionsForFrame(
			request.Execution,
			request.WorkItem.FrameID,
			plan.defaults.Skills,
			plan.defaults.ActiveSkills,
		)
		if activeErr != nil {
			return llmExecutionPlan{}, activeErr
		}
		plan.defaults.ActiveSkills = active
	}

	plan.defaults.MCP, pins, err = b.pinMCPSelections(
		ctx,
		plan.preparedMCP,
		plan.defaults.MCP,
	)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	for _, pin := range pins {
		if err := plan.addArtifact(pin); err != nil {
			return llmExecutionPlan{}, err
		}
	}

	plan.defaults.MCP, err = normalizeMCPSelections(plan.defaults.MCP)
	if err != nil {
		return llmExecutionPlan{}, err
	}

	if err := b.applyInstructionArtifacts(ctx, &plan); err != nil {
		return llmExecutionPlan{}, err
	}

	for _, selection := range plan.defaults.MCP {
		if prepared, found := plan.preparedMCP[selectionKey(selection.Server)]; found &&
			prepared.Prepared {
			for _, value := range prepared.Context {
				plan.addContext(value)
			}
			continue
		}
		if b.mcpTools == nil {
			return llmExecutionPlan{}, errors.New(
				"session v3 mcp runtime is unavailable",
			)
		}
		contextValues, contextErr := b.mcpTools.Context(
			ctx,
			[]workflowsessionRuntime.MCPServerSelection{selection},
		)
		if contextErr != nil {
			return llmExecutionPlan{}, contextErr
		}
		for _, value := range contextValues {
			plan.addContext(value)
		}
	}

	activities, err := llmInputActivitySequence(
		request.Session,
		request.Execution,
		request.WorkItem,
		payload,
		plan.defaults.History,
	)
	if err != nil {
		return llmExecutionPlan{}, err
	}
	plan.activities = append(
		[]workflowsessionRuntime.Activity(nil),
		activities...,
	)

	plan.defaults.SystemInstructions = append(
		[]workflowsessionRuntime.Instruction(nil),
		plan.systemInstructions...,
	)
	return plan, nil
}

type preparedLLMTextContribution struct {
	Dispatch workflowsessionRuntime.TextDispatchPlan
	Label    string
}

func (b *Binder) prepareLLMTextContribution(
	ctx context.Context,
	selection workflowsessionRuntime.ArtifactSelection,
	pin workflowsessionRuntime.ArtifactPin,
) (preparedLLMTextContribution, error) {
	if b.deps.Texts == nil {
		return preparedLLMTextContribution{}, errors.New(
			"session v3 text runtime is unavailable",
		)
	}

	ref := contributionruntime.ArtifactRefForSelection(selection)
	if err := ref.Validate(); err != nil {
		return preparedLLMTextContribution{}, err
	}

	materialized, err := b.deps.Texts.Materialize(ctx, ref)
	if err != nil {
		return preparedLLMTextContribution{}, err
	}
	if materialized.Artifact != ref {
		return preparedLLMTextContribution{}, errors.New(
			"agent text materialization returned another artifact",
		)
	}
	if materialized.ArtifactRevision != pin.Revision ||
		string(materialized.DefinitionDigest) != pin.Digest {
		return preparedLLMTextContribution{}, errors.New(
			"agent text materialization differs from its resolved artifact pin",
		)
	}

	insert, err := textDispatchInsert(string(materialized.Insert))
	if err != nil {
		return preparedLLMTextContribution{}, err
	}
	return preparedLLMTextContribution{
		Dispatch: workflowsessionRuntime.TextDispatchPlan{
			Artifact: pin,
			Insert:   insert,
			Content:  materialized.Content,
		},
		Label: string(materialized.Name),
	}, nil
}

func (b *Binder) applyInstructionArtifacts(
	ctx context.Context,
	plan *llmExecutionPlan,
) error {
	if plan == nil {
		return errors.New("llm execution plan is unavailable")
	}

	for _, selection := range plan.defaults.InstructionArtifacts {
		pin, found := pinForSelection(plan.artifacts, selection)
		if !found {
			return fmt.Errorf(
				"instruction artifact %q has no durable pin",
				selection.ArtifactID,
			)
		}
		contribution, err := b.prepareLLMTextContribution(
			ctx,
			selection,
			pin,
		)
		if err != nil {
			return err
		}
		if contribution.Dispatch.Insert !=
			workflowsessionRuntime.TextDispatchInsertInstructions {
			return fmt.Errorf(
				"instruction artifact %q does not insert instructions",
				selection.ArtifactID,
			)
		}

		plan.addText(contribution.Dispatch)
		plan.addInstruction(workflowsessionRuntime.Instruction{
			ID: "session-text:" +
				selection.RootID + ":" +
				selection.ArtifactID,
			Label:     contribution.Label,
			Content:   contribution.Dispatch.Content,
			Owner:     workflowsessionRuntime.ConfigurationOwnerSession,
			SourceKey: selectionKey(selection),
		})
	}
	return nil
}

func (b *Binder) pinSelections(
	ctx context.Context,
	selections []workflowsessionRuntime.ArtifactSelection,
) (outs []workflowsessionRuntime.ArtifactSelection, pins []workflowsessionRuntime.ArtifactPin, err error) {
	if len(selections) == 0 {
		return nil, nil, nil
	}

	output := make(
		[]workflowsessionRuntime.ArtifactSelection,
		0,
		len(selections),
	)
	pins = make(
		[]workflowsessionRuntime.ArtifactPin,
		0,
		len(selections),
	)
	for _, selection := range selections {
		pin, err := b.pinSelection(ctx, selection)
		if err != nil {
			return nil, nil, err
		}
		output = appendUniqueLLMSelection(
			output,
			pin.Selection(),
		)
		pins = append(pins, pin)
	}
	return output, pins, nil
}

func (b *Binder) pinToolSelections(
	ctx context.Context,
	selections []workflowsessionRuntime.ToolSelection,
) (tools []workflowsessionRuntime.ToolSelection, pins []workflowsessionRuntime.ArtifactPin, err error) {
	if len(selections) == 0 {
		return nil, nil, nil
	}

	output := make(
		[]workflowsessionRuntime.ToolSelection,
		0,
		len(selections),
	)
	pins = make(
		[]workflowsessionRuntime.ArtifactPin,
		0,
		len(selections),
	)
	seen := make(map[string]struct{}, len(selections))
	for _, selection := range selections {
		if err := selection.Validate(); err != nil {
			return nil, nil, err
		}
		pin, err := b.pinSelection(ctx, selection.Artifact)
		if err != nil {
			return nil, nil, err
		}
		key := selectionKey(pin.Selection())
		if _, duplicate := seen[key]; duplicate {
			return nil, nil, errors.New("tool selection is duplicated")
		}
		seen[key] = struct{}{}
		output = append(output, workflowsessionRuntime.ToolSelection{
			Artifact:      pin.Selection(),
			UserArguments: selection.UserArguments.Clone(),
			AutoExecute:   cloneBool(selection.AutoExecute),
		})
		pins = append(pins, pin)
	}
	return output, pins, nil
}

func (b *Binder) pinMCPSelections(
	ctx context.Context,
	preparedMCP map[string]workflowsessionRuntime.WorkflowPreparedMCP,
	selections []workflowsessionRuntime.MCPServerSelection,
) (mcps []workflowsessionRuntime.MCPServerSelection, pins []workflowsessionRuntime.ArtifactPin, err error) {
	if len(selections) == 0 {
		return nil, nil, nil
	}

	output := make(
		[]workflowsessionRuntime.MCPServerSelection,
		0,
		len(selections),
	)
	pins = make(
		[]workflowsessionRuntime.ArtifactPin,
		0,
		len(selections),
	)
	for _, selection := range selections {
		if prepared, found := preparedMCP[selectionKey(selection.Server)]; found &&
			prepared.Prepared {
			value := jsonutil.CloneJSONInValue(selection)
			value.Server = prepared.Server.Selection()
			output = appendUniqueMCPSelection(output, value)
			pins = append(pins, prepared.Server)
			continue
		}
		pin, err := b.pinSelection(ctx, selection.Server)
		if err != nil {
			return nil, nil, err
		}
		value := jsonutil.CloneJSONInValue(selection)
		value.Server = pin.Selection()
		output = appendUniqueMCPSelection(output, value)
		pins = append(pins, pin)
	}
	return output, pins, nil
}

func (b *Binder) pinSelection(
	ctx context.Context,
	selection workflowsessionRuntime.ArtifactSelection,
) (workflowsessionRuntime.ArtifactPin, error) {
	return contributionruntime.PinArtifactSelection(ctx, b.deps.Artifacts, selection)
}

func (p *llmExecutionPlan) addArtifact(
	pin workflowsessionRuntime.ArtifactPin,
) error {
	for _, current := range p.artifacts {
		if current.RootID != pin.RootID ||
			current.ArtifactID != pin.ArtifactID {
			continue
		}
		if current != pin {
			return errors.New(
				"model execution plan contains conflicting artifact pins",
			)
		}
		return nil
	}
	p.artifacts = append(p.artifacts, pin)
	return nil
}

func (p *llmExecutionPlan) addInstruction(
	instruction workflowsessionRuntime.Instruction,
) {
	if instruction.Owner == "" {
		instruction.Owner = workflowsessionRuntime.ConfigurationOwnerSession
	}
	instruction.SourceKey = firstText(instruction.SourceKey, instructionKey(instruction))
	instruction.Content = strings.TrimSpace(instruction.Content)
	if instruction.Content == "" {
		return
	}
	for _, current := range p.systemInstructions {
		if instruction.ID != "" &&
			instruction.ID == current.ID {
			return
		}
		if instruction.SourceKey == current.SourceKey {
			return
		}
	}
	p.systemInstructions = append(
		p.systemInstructions,
		instruction,
	)
}

func (p *llmExecutionPlan) addText(
	value workflowsessionRuntime.TextDispatchPlan,
) {
	if p == nil {
		return
	}
	for index := range p.texts {
		current := &p.texts[index]
		if current.Artifact.RootID != value.Artifact.RootID ||
			current.Artifact.ArtifactID != value.Artifact.ArtifactID ||
			current.Insert != value.Insert {
			continue
		}
		if current.Content == "" {
			current.Content = value.Content
		}
		return
	}
	p.texts = append(p.texts, value)
}

func textDispatchInsert(
	value string,
) (workflowsessionRuntime.TextDispatchInsert, error) {
	switch value {
	case string(workflowsessionRuntime.TextDispatchInsertInstructions):
		return workflowsessionRuntime.TextDispatchInsertInstructions, nil
	case string(workflowsessionRuntime.TextDispatchInsertUserMessage):
		return workflowsessionRuntime.TextDispatchInsertUserMessage, nil
	default:
		return "", fmt.Errorf("unsupported text dispatch insert %q", value)
	}
}

func (p *llmExecutionPlan) addContext(value string) {
	value = strings.TrimSpace(value)
	if value == "" {
		return
	}
	if slices.Contains(p.context, value) {
		return
	}
	p.context = append(p.context, value)
}

func (p *llmExecutionPlan) systemPrompt() string {
	parts := make([]string, 0, len(p.systemInstructions))
	for _, instruction := range p.systemInstructions {
		if strings.TrimSpace(instruction.Content) != "" {
			parts = append(parts, instruction.Content)
		}
	}
	return strings.Join(parts, "\n\n")
}

func cloneLLMArtifactSelection(
	value *workflowsessionRuntime.ArtifactSelection,
) *workflowsessionRuntime.ArtifactSelection {
	if value == nil {
		return nil
	}
	output := *value
	return &output
}

func appendUniqueLLMSelection(
	values []workflowsessionRuntime.ArtifactSelection,
	value workflowsessionRuntime.ArtifactSelection,
) []workflowsessionRuntime.ArtifactSelection {
	for index := range values {
		if values[index].RootID != value.RootID ||
			values[index].ArtifactID != value.ArtifactID {
			continue
		}
		values[index] = value
		return values
	}
	return append(values, value)
}

func appendUniqueLLMToolSelection(
	values []workflowsessionRuntime.ToolSelection,
	value workflowsessionRuntime.ToolSelection,
) []workflowsessionRuntime.ToolSelection {
	for index := range values {
		current := values[index]
		if current.Artifact.RootID != value.Artifact.RootID ||
			current.Artifact.ArtifactID != value.Artifact.ArtifactID {
			continue
		}

		// Earlier effective values are more specific. A Session or invocation
		// selection must not be overwritten by an inherited Agent or Workspace
		// contribution.
		return values
	}
	return append(values, workflowsessionRuntime.CloneToolSelection(value))
}

func appendUniqueMCPSelection(
	values []workflowsessionRuntime.MCPServerSelection,
	value workflowsessionRuntime.MCPServerSelection,
) []workflowsessionRuntime.MCPServerSelection {
	for index := range values {
		if values[index].Server.RootID != value.Server.RootID ||
			values[index].Server.ArtifactID != value.Server.ArtifactID {
			continue
		}

		// Earlier effective values are more specific. Invocation and Session
		// selections must not be replaced by later Agent or Workspace defaults.
		return values
	}
	return append(values, value)
}
