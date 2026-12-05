package sessionruntime

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"strings"
	"time"

	"github.com/flexigpt/agentskills-go/document"
	"github.com/flexigpt/agentskills-go/provider"
	agentskillsRuntime "github.com/flexigpt/agentskills-go/runtime"
	inferenceSpec "github.com/flexigpt/inference-go/spec"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	inferenceRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/inference"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/attachmentruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/cryptoutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
)

const operationResolutionVersion = uint32(1)

type coordinator struct {
	providers         *inferenceRuntime.ProviderSetAPI
	models            *modelruntime.SourceResolver
	artifactSnapshots ArtifactSnapshotReader

	agents     *agentAPI.Service
	workspaces *workspaceAPI.Service
	texts      textMaterializer
	tools      *toolAPI.Service

	skillResolver *skillruntime.Resolver
	skillRuntime  *skillRuntime.Service

	mcpRuntime  *mcpConnection.MCPRuntimeManager
	attachments *attachmentruntime.ReferenceMaterializer
}

type textMaterializer interface {
	Materialize(
		ctx context.Context,
		ref artifactModel.ArtifactRef,
	) (textAPI.Materialization, error)
}

func newCoordinator(
	dependencies Dependencies,
	attachments *attachmentruntime.ReferenceMaterializer,
) *coordinator {
	return &coordinator{
		providers:         dependencies.Providers,
		models:            dependencies.Models,
		artifactSnapshots: dependencies.ArtifactSnapshots,
		agents:            dependencies.Agents,
		workspaces:        dependencies.Workspaces,
		texts:             dependencies.Texts,
		tools:             dependencies.Tools,
		skillResolver:     dependencies.SkillResolver,
		skillRuntime:      dependencies.SkillRuntime,
		mcpRuntime:        dependencies.MCPRuntime,
		attachments:       attachments,
	}
}

type preparedOperation struct {
	configuration  inferenceRuntime.RuntimeConfiguration
	inputs         []inferenceSpec.InputUnion
	currentInputs  []inferenceSpec.InputUnion
	currentContext []string
	toolChoices    []inferenceSpec.ToolChoice
	bindings       preparedBindings
	skills         preparedSkills
}

type preparedBindings struct {
	byChoice map[string]basesession.ToolCallProposal
	byName   map[string]basesession.ToolCallProposal
}

type preparedSkills struct {
	definitions  []provider.SkillDef
	pins         []basesession.ArtifactPin
	byArtifact   map[string]provider.SkillDef
	byDefinition map[provider.SkillDef]basesession.ArtifactReference
}

type operationPlan struct {
	summary                  basesession.OperationResolutionSummary
	model                    *basesession.ArtifactSelection
	modelOwner               basesession.ConfigurationOwner
	includeModelSystemPrompt *bool
	instructions             []instructionContribution
	tools                    []toolContribution
	skills                   []skillContribution
	activeSkills             map[string]struct{}
	activeSkillSelections    map[string]basesession.ArtifactSelection
	mcp                      []basesession.MCPServerSelection
	mcpUses                  map[string]*basesession.ResolvedArtifact
	mcpOwners                map[string]basesession.ConfigurationOwner
	mcpRequired              map[string]bool
	userContexts             []string
}

type instructionContribution struct {
	key   string
	owner basesession.ConfigurationOwner
	label string
	text  string
	item  basesession.ResolutionItem
}

type materializedTextContribution struct {
	text   string
	insert string
	used   *basesession.ResolvedArtifact
	label  string
}

type toolContribution struct {
	key         string
	owner       basesession.ConfigurationOwner
	target      *composition.CapabilityTarget
	selection   *basesession.ToolSelectionIntent
	autoExecute *bool
	required    bool
	item        basesession.ResolutionItem
}

type skillContribution struct {
	key         string
	owner       basesession.ConfigurationOwner
	selection   basesession.ArtifactSelection
	item        basesession.ResolutionItem
	instruction bool
	required    bool
}

func (c *coordinator) PrepareSubmission(
	ctx context.Context,
	request basesession.SubmissionPreparationRequest,
) (basesession.PreparedSubmission, error) {
	defaults, err := jsonutil.CloneJSON(request.Defaults)
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	if err := normalizeConfigurationIntent(&defaults); err != nil {
		return basesession.PreparedSubmission{}, err
	}
	input, err := cloneBaseUserInput(request.Input)
	if err != nil {
		return basesession.PreparedSubmission{}, err
	}
	if err := normalizeAppContextUpdates(input.AppContext); err != nil {
		return basesession.PreparedSubmission{}, err
	}

	return basesession.PreparedSubmission{
		Defaults:             defaults,
		Input:                input,
		PersistConfiguration: request.PersistConfiguration,
	}, nil
}

func (c *coordinator) PrepareModelOperation(
	ctx context.Context,
	request basesession.ModelOperationPreparationRequest,
) (basesession.OperationPreparation, error) {
	if request.Replay != nil &&
		len(request.Replay.RuntimeConfiguration) != 0 {
		return c.rehydratePreparedOperation(
			ctx,
			*request.Replay,
		)
	}

	plan := operationPlan{
		summary: basesession.OperationResolutionSummary{
			Version: operationResolutionVersion,
		},
		activeSkills:          make(map[string]struct{}),
		activeSkillSelections: make(map[string]basesession.ArtifactSelection),
		mcpUses:               make(map[string]*basesession.ResolvedArtifact),
		mcpOwners:             make(map[string]basesession.ConfigurationOwner),
		mcpRequired:           make(map[string]bool),
	}

	if err := c.resolveAgent(ctx, request.Defaults.Agent, &plan); err != nil {
		return basesession.OperationPreparation{}, err
	}
	if err := c.resolveWorkspace(ctx, request.Defaults.Workspace, &plan); err != nil {
		return basesession.OperationPreparation{}, err
	}
	if err := c.applySessionOverrides(
		ctx,
		request.Defaults,
		&plan,
	); err != nil {
		return basesession.OperationPreparation{}, err
	}

	if plan.model == nil {
		return basesession.OperationPreparation{}, operationPreparationError(
			"model_selection_missing",
			"no effective Model selection is available",
			plan.summary,
			nil,
		)
	}

	modelOwner := plan.modelOwner
	if modelOwner == "" {
		modelOwner = basesession.ConfigurationOwnerSession
	}

	modelRef, err := artifactRef(*plan.model)
	if err != nil {
		return basesession.OperationPreparation{}, operationPreparationError(
			"model_selection_invalid",
			err.Error(),
			plan.summary,
			err,
		)
	}

	modelOverrides,
		explicitSystemPrompt,
		clearModelSystemPrompt := splitModelSystemPromptOverride(
		request.Defaults.ModelOverrides,
	)
	modelPatch, err := modelRequestPatch(modelOverrides)
	if err != nil {
		return basesession.OperationPreparation{}, operationPreparationError(
			"model_override_invalid",
			err.Error(),
			plan.summary,
			err,
		)
	}
	if plan.modelOwner == basesession.ConfigurationOwnerAgent &&
		plan.includeModelSystemPrompt != nil &&
		!*plan.includeModelSystemPrompt {
		clearModelSystemPrompt = true
	}

	modelConfig, usedModel, err := c.models.ResolveRuntimeModelWithRequestPatch(
		ctx,
		modelRef,
		modelPatch,
	)
	if err != nil {
		return basesession.OperationPreparation{}, operationPreparationError(
			"model_unavailable",
			err.Error(),
			plan.summary,
			err,
		)
	}
	usedModelArtifact := resolvedArtifactFromModelUse(usedModel)
	if err := requireSelectionPin(*plan.model, usedModelArtifact); err != nil {
		plan.summary.Model = &basesession.ResolutionItem{
			Key:      plan.model.CanonicalKey(),
			Kind:     "model",
			Owner:    modelOwner,
			State:    basesession.ResolutionStateStale,
			Selected: plan.model,
			Used:     usedModelArtifact,
			Reason:   err.Error(),
		}
		return basesession.OperationPreparation{}, operationPreparationError(
			"model_selection_stale",
			err.Error(),
			plan.summary,
			err,
		)
	}
	plan.summary.Model = &basesession.ResolutionItem{
		Key:      plan.model.CanonicalKey(),
		Kind:     "model",
		Owner:    modelOwner,
		State:    basesession.ResolutionStateIncluded,
		Selected: plan.model,
		Used:     usedModelArtifact,
	}
	skills, effectiveSkills, activeSkills, skillInstructions, err := c.prepareSkills(
		ctx,
		plan.skills,
		plan.activeSkills,
		plan.activeSkillSelections,
		&plan.summary,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	plan.instructions = insertGeneratedInstructions(
		plan.instructions,
		skillInstructions,
	)

	systemParts := make([]string, 0, len(plan.instructions)+1)
	if !clearModelSystemPrompt &&
		strings.TrimSpace(modelConfig.ModelParam.SystemPrompt) != "" {
		systemParts = append(systemParts, modelConfig.ModelParam.SystemPrompt)
	}
	for _, contribution := range plan.instructions {
		if strings.TrimSpace(contribution.text) == "" {
			continue
		}
		systemParts = append(systemParts, contribution.text)
		plan.summary.Instructions = append(
			plan.summary.Instructions,
			contribution.item,
		)
	}
	if explicitSystemPrompt != nil &&
		strings.TrimSpace(*explicitSystemPrompt) != "" {
		systemParts = append(systemParts, *explicitSystemPrompt)
	}
	modelConfig.ModelParam.SystemPrompt = strings.Join(systemParts, "\n\n")

	modelConfig, preparedRuntimeConfiguration, err := c.models.
		FinalizePreparedRuntimeConfiguration(
			usedModel.PreparedRuntimeConfiguration,
			modelConfig,
		)
	if err != nil {
		return basesession.OperationPreparation{}, operationPreparationError(
			"model_configuration_capture_failed",
			err.Error(),
			plan.summary,
			err,
		)
	}

	toolChoices, bindings, err := c.prepareTools(ctx, plan.tools, &plan.summary)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	mcpChoices, mcpBindings, mcpInputs, err := c.prepareMCP(
		ctx,
		plan.mcp,
		plan.mcpUses,
		plan.mcpOwners,
		plan.mcpRequired,
		&plan.summary,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	capturedChoices, capturedBindings, err := prepareCapturedToolChoices(
		request.CapturedInvocation,
	)
	if err != nil {
		return basesession.OperationPreparation{}, operationPreparationError(
			"captured_tool_choices_invalid",
			err.Error(),
			plan.summary,
			err,
		)
	}
	toolChoices, bindings, err = mergeToolBindings(
		toolChoices,
		bindings,
		mcpChoices,
		mcpBindings,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	toolChoices, bindings, err = mergeToolBindings(
		toolChoices,
		bindings,
		capturedChoices,
		capturedBindings,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	inputs, currentInputs, currentContext, err := c.buildInputs(
		ctx,
		request.History,
		request.Current,
		append(plan.userContexts, mcpInputs...),
	)
	if err != nil {
		return basesession.OperationPreparation{}, operationPreparationError(
			"input_preparation_failed",
			err.Error(),
			plan.summary,
			err,
		)
	}

	for index := range request.Current.Attachments {
		plan.summary.Attachments = append(
			plan.summary.Attachments,
			basesession.ResolutionItem{
				Key:   attachmentHandleKey(request.Current.Attachments[index]),
				Kind:  "attachment",
				Owner: basesession.ConfigurationOwnerUser,
				State: basesession.ResolutionStateIncluded,
			},
		)
	}

	providerInputs, err := marshalInputUnions(inputs)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	currentProviderInputs, err := marshalInputUnions(currentInputs)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	providerToolChoices, err := marshalToolChoices(toolChoices)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	data := &preparedOperation{
		configuration:  modelConfig,
		inputs:         inputs,
		currentInputs:  currentInputs,
		currentContext: currentContext,
		toolChoices:    toolChoices,
		bindings:       bindings,
		skills:         skills,
	}

	fingerprint, err := preparedOperationFingerprint(
		request,
		plan.summary,
		effectiveSkills,
		toolChoices,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	return basesession.OperationPreparation{
		State:                 basesession.PreparationStatePrepared,
		Fingerprint:           fingerprint,
		PreparedAt:            time.Now().UTC(),
		Resolution:            plan.summary,
		EffectiveSkills:       effectiveSkills,
		ActiveSkills:          activeSkills,
		RuntimeConfiguration:  preparedRuntimeConfiguration,
		ProviderInputs:        providerInputs,
		CurrentProviderInputs: currentProviderInputs,
		ProviderToolChoices:   providerToolChoices,
		ProviderToolProposals: preparedToolProposals(bindings),
		Private:               data,
	}, nil
}

func (c *coordinator) ExecuteModel(
	ctx context.Context,
	request basesession.ModelExecutionRequest,
	stream basesession.ModelStream,
) (basesession.ModelExecutionResult, error) {
	if err := basesession.RequirePreparedOperation(request.Preparation); err != nil {
		return basesession.ModelExecutionResult{
			Error: &basesession.OperationError{
				Code:    "prepared_operation_unavailable",
				Message: err.Error(),
			},
		}, nil
	}

	data, ok := request.Preparation.Private.(*preparedOperation)
	if !ok || data == nil {
		return basesession.ModelExecutionResult{
			Error: &basesession.OperationError{
				Code:    "prepared_operation_unavailable",
				Message: "prepared operation belongs to another runtime adapter",
			},
		}, nil
	}

	configuration := data.configuration
	inputs := data.inputs
	currentInputs := data.currentInputs
	currentContext := data.currentContext
	toolChoices := data.toolChoices
	bindings := data.bindings

	if len(data.skills.definitions) != 0 {
		skillPrompt, skillChoices, skillBindings, err := c.hydrateSkillSession(
			ctx,
			request.SkillSessionID,
			data.skills,
		)
		if err != nil {
			return basesession.ModelExecutionResult{
				Error: &basesession.OperationError{
					Code:    "skill_session_unavailable",
					Message: err.Error(),
				},
			}, nil
		}
		if strings.TrimSpace(skillPrompt) != "" {
			configuration.ModelParam.SystemPrompt = appendSystemPrompt(
				configuration.ModelParam.SystemPrompt,
				skillPrompt,
			)
		}
		toolChoices, bindings, err = mergeToolBindings(
			toolChoices,
			bindings,
			skillChoices,
			skillBindings,
		)
		if err != nil {
			return basesession.ModelExecutionResult{
				Error: &basesession.OperationError{
					Code:    "prepared_tool_collision",
					Message: err.Error(),
				},
			}, nil
		}
	}

	response, executeErr := c.providers.FetchCompletion(
		ctx,
		&inferenceRuntime.CompletionRequest{
			Configuration:    configuration,
			Inputs:           inputs,
			ToolChoices:      toolChoices,
			OnStreamText:     stream.OnText,
			OnStreamThinking: stream.OnThinking,
		},
	)

	hydratedInputs, marshalErr := marshalInputUnions(currentInputs)
	if marshalErr != nil {
		return basesession.ModelExecutionResult{}, fmt.Errorf(
			"canonicalize hydrated current inputs: %w",
			marshalErr,
		)
	}
	result := basesession.ModelExecutionResult{
		HydratedCurrentInputs:  hydratedInputs,
		HydratedCurrentContext: currentContext,
		AttachmentsHydrated:    len(request.Current.Attachments) != 0,
	}
	if response == nil || response.Body == nil ||
		response.Body.InferenceResponse == nil {
		if executeErr != nil {
			result.Error = &basesession.OperationError{
				Code:    "completion_failed",
				Message: executeErr.Error(),
			}
			return result, nil
		}
		result.Error = &basesession.OperationError{
			Code:    "empty_completion_response",
			Message: "provider execution returned no completion response",
		}
		return result, nil
	}

	providerResponse := response.Body.InferenceResponse
	if providerResponse.Usage != nil {
		usage := *providerResponse.Usage
		result.Usage = &usage
	}

	// Preserve the exact debugger payload emitted by inference-go for this
	// provider invocation. Do not derive debug information from prepared
	// inputs, protocol outputs, or transcript state: those are not necessarily
	// the actual provider HTTP request/response.
	debugDetails, debugDetailsErr := marshalProviderDebugDetails(
		providerResponse.DebugDetails,
	)
	if debugDetailsErr != nil {
		result.DebugDetailsError = debugDetailsErr.Error()
	} else {
		result.DebugDetails = debugDetails
	}

	protocolOutputs, marshalErr := marshalOutputUnions(providerResponse.Outputs)
	if marshalErr != nil {
		return basesession.ModelExecutionResult{}, fmt.Errorf(
			"canonicalize provider protocol outputs: %w",
			marshalErr,
		)
	}
	result.ProtocolOutputs = protocolOutputs
	if providerResponse.Error != nil {
		result.Error = &basesession.OperationError{
			Code:    providerResponse.Error.Code,
			Message: providerResponse.Error.Message,
		}
	}

	text, thinking, calls := decodeCompletionOutputs(
		providerResponse.Outputs,
		bindings,
	)
	result.Text = text
	result.Thinking = thinking
	result.ToolCalls = calls
	result.Usable = strings.TrimSpace(text) != "" ||
		len(calls) != 0 ||
		hasUsableProtocolOutput(providerResponse.Outputs)

	if executeErr != nil && result.Error == nil {
		result.Error = &basesession.OperationError{
			Code:    "completion_failed",
			Message: executeErr.Error(),
		}
	}

	return result, nil
}

// PrepareUserMessageSkillTemplate is the only runtime-setup path used by
// frontend Composer template insertion. The frontend never calls Skill Runtime
// rendering directly.
func (c *coordinator) PrepareUserMessageSkillTemplate(
	ctx context.Context,
	request basesession.UserMessageSkillTemplatePreparationRequest,
) (basesession.UserMessageSkillTemplateResult, error) {
	skill, text, err := c.renderSelectedSkill(
		ctx,
		request.Skill,
		request.Arguments,
		document.SkillInsertUserMessage,
	)
	if err != nil {
		return basesession.UserMessageSkillTemplateResult{}, err
	}
	return basesession.UserMessageSkillTemplateResult{
		Skill: skill,
		Text:  text,
	}, nil
}

func (c *coordinator) PreviewInstructionSkill(
	ctx context.Context,
	request basesession.InstructionSkillPreviewRequest,
) (basesession.InstructionSkillPreviewResult, error) {
	skill, text, err := c.renderSelectedSkill(
		ctx,
		request.Skill,
		request.Arguments,
		document.SkillInsertInstructions,
	)
	if err != nil {
		return basesession.InstructionSkillPreviewResult{}, err
	}
	return basesession.InstructionSkillPreviewResult{
		Skill: skill,
		Text:  text,
	}, nil
}

func (c *coordinator) renderSelectedSkill(
	ctx context.Context,
	selection basesession.ArtifactSelection,
	arguments map[string]string,
	expectedInsert document.SkillInsert,
) (basesession.ArtifactReference, string, error) {
	ref, err := artifactRef(selection)
	if err != nil {
		return basesession.ArtifactReference{}, "", err
	}

	resolved, err := c.skillResolver.ResolveSkills(
		ctx,
		[]artifactModel.ArtifactRef{ref},
	)
	if err != nil {
		return basesession.ArtifactReference{}, "", err
	}
	if len(resolved.Values) != 1 {
		return basesession.ArtifactReference{}, "", errors.New(
			"skill resolver did not return exactly one Skill",
		)
	}

	value := resolved.Values[0]
	if value.Artifact != ref {
		return basesession.ArtifactReference{}, "", errors.New(
			"skill resolver returned another Artifact",
		)
	}
	if !value.Enabled {
		return basesession.ArtifactReference{}, "", errors.New(
			"selected user-message Skill is disabled",
		)
	}

	used := resolvedArtifact(
		value.Artifact,
		value.Revision,
		cryptoutil.Digest(value.DefinitionDigest),
	)
	if err := requireSelectionPin(selection, used); err != nil {
		return basesession.ArtifactReference{}, "", err
	}

	records, err := c.skillRuntime.ListAgentSkills(
		ctx,
		&agentskillsRuntime.SkillListFilter{
			AllowSkills: []provider.SkillDef{value.Definition},
		},
	)
	if err != nil {
		return basesession.ArtifactReference{}, "", err
	}

	found := false
	for _, record := range records {
		if record.Def != value.Definition {
			continue
		}

		insert, supported := document.NormalizeSkillInsert(record.Insert)
		if !supported || insert != expectedInsert {
			return basesession.ArtifactReference{}, "", errors.New(
				"selected Skill has a different insertion behavior",
			)
		}
		found = true
		break
	}
	if !found {
		return basesession.ArtifactReference{}, "", errors.New(
			"skill runtime did not index the selected Skill",
		)
	}

	rendered, err := c.skillRuntime.RenderSkill(
		ctx,
		&skillRuntime.RenderSkillRequest{
			Body: &skillRuntime.RenderSkillRequestBody{
				Definition: value.Definition,
				Arguments:  maps.Clone(arguments),
			},
		},
	)
	if err != nil {
		return basesession.ArtifactReference{}, "", err
	}
	if rendered == nil || rendered.Body == nil {
		return basesession.ArtifactReference{}, "", errors.New(
			"skill runtime returned no rendered Skill",
		)
	}

	return sessionArtifactReference(value.Artifact), rendered.Body.Text, nil
}

func cloneBaseUserInput(
	value basesession.UserInput,
) (basesession.UserInput, error) {
	output, err := jsonutil.CloneJSON(value)
	if err != nil {
		return basesession.UserInput{}, err
	}
	references, err := jsonutil.CloneJSON(value.AttachmentReferences)
	if err != nil {
		return basesession.UserInput{}, err
	}
	output.MessageID = value.MessageID
	output.MessageCreatedAt = value.MessageCreatedAt
	output.AttachmentReferences = references
	return output, nil
}

func normalizeConfigurationIntent(
	configuration *basesession.SessionConfiguration,
) error {
	if configuration == nil {
		return errors.New("session configuration is required")
	}
	if err := normalizeArtifactSelection(configuration.Agent); err != nil {
		return fmt.Errorf("agent selection: %w", err)
	}
	if err := normalizeArtifactSelection(configuration.Model); err != nil {
		return fmt.Errorf("model selection: %w", err)
	}
	if configuration.Workspace != nil {
		if err := normalizeArtifactSelection(&configuration.Workspace.Workspace); err != nil {
			return fmt.Errorf("workspace selection: %w", err)
		}
		if err := normalizeArtifactOverrides(configuration.Workspace.Context); err != nil {
			return fmt.Errorf("workspace context overrides: %w", err)
		}
		if err := normalizeArtifactOverrides(configuration.Workspace.Skills); err != nil {
			return fmt.Errorf("workspace skill overrides: %w", err)
		}
		if err := normalizeMCPOverrides(configuration.Workspace.MCP); err != nil {
			return fmt.Errorf("workspace MCP overrides: %w", err)
		}
	}
	if err := normalizeInstructionOverrides(configuration.Instructions); err != nil {
		return err
	}
	if err := normalizeToolOverrides(configuration.Tools); err != nil {
		return err
	}
	if err := normalizeArtifactOverrides(configuration.Skills); err != nil {
		return err
	}
	if err := normalizeActiveSkillOverrides(configuration.ActiveSkills); err != nil {
		return err
	}
	if err := normalizeMCPOverrides(configuration.MCP); err != nil {
		return err
	}
	if err := normalizeModelOverrides(&configuration.ModelOverrides); err != nil {
		return err
	}

	canonical, err := canonicalValue(configuration.Metadata)
	if err != nil {
		return fmt.Errorf("session metadata: %w", err)
	}
	configuration.Metadata = canonical
	return nil
}

func normalizeArtifactSelection(selection *basesession.ArtifactSelection) error {
	if selection == nil {
		return nil
	}
	if strings.TrimSpace(selection.RootID) == "" ||
		strings.TrimSpace(selection.ArtifactID) == "" ||
		strings.TrimSpace(selection.RootID) != selection.RootID ||
		strings.TrimSpace(selection.ArtifactID) != selection.ArtifactID {
		return errors.New("artifact identity is incomplete")
	}
	return nil
}

func normalizeArtifactOverrides(
	overrides []basesession.ArtifactOverride,
) error {
	seen := make(map[string]struct{}, len(overrides))
	for index := range overrides {
		override := &overrides[index]
		if strings.TrimSpace(override.Key) == "" {
			return errors.New("artifact override key is required")
		}
		if _, duplicate := seen[override.Key]; duplicate {
			return fmt.Errorf("duplicate Artifact override key %q", override.Key)
		}
		seen[override.Key] = struct{}{}
		switch override.Mode {
		case basesession.CollectionOverrideInherit,
			basesession.CollectionOverrideRemove:
			if override.Value != nil {
				return errors.New("inherit or remove Artifact overrides cannot contain a value")
			}
		case basesession.CollectionOverrideAdd,
			basesession.CollectionOverrideReplace:
			if override.Value == nil {
				return errors.New("add or replace Artifact overrides require a value")
			}
			if err := normalizeArtifactSelection(override.Value); err != nil {
				return err
			}
		default:
			return fmt.Errorf("unsupported Artifact override mode %q", override.Mode)
		}
	}
	return nil
}

func normalizeInstructionOverrides(
	overrides []basesession.InstructionOverride,
) error {
	seen := make(map[string]struct{}, len(overrides))
	for index := range overrides {
		override := &overrides[index]
		if strings.TrimSpace(override.Key) == "" {
			return errors.New("instruction override key is required")
		}
		if _, duplicate := seen[override.Key]; duplicate {
			return fmt.Errorf("duplicate instruction override key %q", override.Key)
		}
		seen[override.Key] = struct{}{}

		switch override.Mode {
		case basesession.CollectionOverrideInherit,
			basesession.CollectionOverrideRemove:
			if override.Value != nil {
				return errors.New("inherit or remove instruction overrides cannot contain a value")
			}
		case basesession.CollectionOverrideAdd,
			basesession.CollectionOverrideReplace:
			if override.Value == nil {
				return errors.New("add or replace instruction overrides require a value")
			}
			if override.Value.Artifact != nil {
				if err := normalizeArtifactSelection(override.Value.Artifact); err != nil {
					return err
				}
			}
			if override.Value.Artifact == nil &&
				strings.TrimSpace(override.Value.Text) == "" {
				return errors.New("inline instruction text or Artifact source is required")
			}
		default:
			return fmt.Errorf("unsupported instruction override mode %q", override.Mode)
		}
	}
	return nil
}

func normalizeToolOverrides(
	overrides []basesession.ToolOverride,
) error {
	seen := make(map[string]struct{}, len(overrides))
	for index := range overrides {
		override := &overrides[index]
		if strings.TrimSpace(override.Key) == "" {
			return errors.New("tool override key is required")
		}
		if _, duplicate := seen[override.Key]; duplicate {
			return fmt.Errorf("duplicate Tool override key %q", override.Key)
		}
		seen[override.Key] = struct{}{}

		switch override.Mode {
		case basesession.CollectionOverrideInherit,
			basesession.CollectionOverrideRemove:
			if override.Value != nil {
				return errors.New("inherit or remove Tool overrides cannot contain a value")
			}
		case basesession.CollectionOverrideAdd,
			basesession.CollectionOverrideReplace:
			if override.Value == nil {
				return errors.New("add or replace Tool overrides require a value")
			}
			if err := normalizeArtifactSelection(&override.Value.Artifact); err != nil {
				return err
			}
			canonical, err := canonicalValue(override.Value.UserArguments)
			if err != nil {
				return fmt.Errorf("tool arguments: %w", err)
			}
			override.Value.UserArguments = canonical
		default:
			return fmt.Errorf("unsupported Tool override mode %q", override.Mode)
		}
	}
	return nil
}

func normalizeActiveSkillOverrides(
	overrides []basesession.ActiveSkillOverride,
) error {
	seen := make(map[string]struct{}, len(overrides))
	for index := range overrides {
		override := &overrides[index]
		if strings.TrimSpace(override.Key) == "" {
			return errors.New("active Skill override key is required")
		}
		if _, duplicate := seen[override.Key]; duplicate {
			return fmt.Errorf("duplicate active Skill override key %q", override.Key)
		}
		seen[override.Key] = struct{}{}

		switch override.Mode {
		case basesession.ActivityOverrideInherit,
			basesession.ActivityOverrideDeactivate:
			if override.Value != nil {
				return errors.New("inherit or deactivate overrides cannot contain a value")
			}
		case basesession.ActivityOverrideActivate:
			if override.Value == nil {
				return errors.New("activate override requires a Skill Artifact")
			}
			if err := normalizeArtifactSelection(override.Value); err != nil {
				return err
			}
		default:
			return fmt.Errorf("unsupported active Skill override mode %q", override.Mode)
		}
	}
	return nil
}

func normalizeMCPOverrides(
	overrides []basesession.MCPServerOverride,
) error {
	seen := make(map[string]struct{}, len(overrides))
	for index := range overrides {
		override := &overrides[index]
		if strings.TrimSpace(override.Key) == "" {
			return errors.New("MCP override key is required")
		}
		if _, duplicate := seen[override.Key]; duplicate {
			return fmt.Errorf("duplicate MCP override key %q", override.Key)
		}
		seen[override.Key] = struct{}{}

		switch override.Mode {
		case basesession.CollectionOverrideInherit,
			basesession.CollectionOverrideRemove:
			if override.Value != nil {
				return errors.New("inherit or remove MCP overrides cannot contain a value")
			}
		case basesession.CollectionOverrideAdd,
			basesession.CollectionOverrideReplace:
			if override.Value == nil {
				return errors.New("add or replace MCP overrides require a value")
			}
			if err := normalizeMCPSelection(*override.Value); err != nil {
				return err
			}
		default:
			return fmt.Errorf("unsupported MCP override mode %q", override.Mode)
		}
	}
	return nil
}

func normalizeMCPSelection(
	selection basesession.MCPServerSelection,
) error {
	if err := normalizeArtifactSelection(&selection.Server); err != nil {
		return err
	}
	switch selection.ToolExposure {
	case basesession.MCPToolExposureNone,
		basesession.MCPToolExposureAll,
		basesession.MCPToolExposureSelected:
	default:
		return fmt.Errorf("unsupported MCP Tool exposure %q", selection.ToolExposure)
	}
	if selection.ToolExposure == basesession.MCPToolExposureSelected &&
		len(selection.SelectedTools) == 0 {
		return errors.New("selected MCP Tool exposure requires selected Tools")
	}
	return nil
}

func normalizeModelOverrides(
	overrides *basesession.ModelDefaultsOverride,
) error {
	if overrides == nil {
		return nil
	}
	seen := make(map[basesession.ModelDefaultField]struct{}, len(overrides.Clear))
	for _, field := range overrides.Clear {
		if _, duplicate := seen[field]; duplicate {
			return fmt.Errorf("duplicate Model default clear field %q", field)
		}
		seen[field] = struct{}{}
	}
	for key, raw := range overrides.AdapterParameters {
		if strings.TrimSpace(key) == "" {
			return errors.New("model adapter parameter key is empty")
		}
		canonical, err := canonicalValue(raw)
		if err != nil {
			return fmt.Errorf("model adapter parameter %q: %w", key, err)
		}
		overrides.AdapterParameters[key] = canonical
	}
	if overrides.Output != nil &&
		overrides.Output.Format != nil &&
		overrides.Output.Format.JSONSchema != nil {
		value := overrides.Output.Format.JSONSchema
		canonical, err := canonicalValue(value.Schema)
		if err != nil {
			return fmt.Errorf("model output JSON schema: %w", err)
		}
		value.Schema = canonical
	}
	return nil
}

func normalizeAppContextUpdates(
	updates []basesession.AppContextUpdate,
) error {
	for index := range updates {
		update := &updates[index]
		if strings.TrimSpace(string(update.AppInstanceID)) == "" ||
			strings.TrimSpace(string(update.ViewID)) == "" ||
			strings.TrimSpace(update.ServerID) == "" {
			return errors.New("mcp app context update scope is incomplete")
		}
		canonical, err := canonicalValue(update.StructuredContent)
		if err != nil {
			return fmt.Errorf("MCP App context update %d: %w", index, err)
		}
		update.StructuredContent = canonical
	}
	return nil
}

func canonicalValue(
	value jsonutil.CanonicalValue,
) (jsonutil.CanonicalValue, error) {
	if len(value) == 0 {
		return nil, nil
	}
	if !value.Valid() {
		return nil, errors.New("value is not canonical JSON")
	}
	return value.Clone(), nil
}

func artifactRef(selection basesession.ArtifactSelection) (artifactModel.ArtifactRef, error) {
	value := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(selection.RootID),
		ArtifactID: artifactModel.ArtifactID(selection.ArtifactID),
	}
	if err := value.Validate(); err != nil {
		return artifactModel.ArtifactRef{}, err
	}
	return value, nil
}

func (c *coordinator) resolveArtifactSelection(
	ctx context.Context,
	selection basesession.ArtifactSelection,
) (*basesession.ResolvedArtifact, error) {
	ref, err := artifactRef(selection)
	if err != nil {
		return nil, err
	}

	values, err := c.artifactSnapshots.GetMany(
		ctx,
		[]artifactModel.ArtifactRef{ref},
	)
	if err != nil {
		return nil, err
	}
	if len(values) != 1 || values[0].Ref() != ref {
		return nil, errors.New(
			"artifact snapshot reader returned an unexpected Artifact",
		)
	}

	return resolvedArtifact(
		ref,
		values[0].Revision,
		digestFromArtifact(values[0]),
	), nil
}

func resolvedArtifactFromModelUse(
	value *modelruntime.RuntimeModelUse,
) *basesession.ResolvedArtifact {
	if value == nil {
		return nil
	}
	return &basesession.ResolvedArtifact{
		RootID:     value.RootID,
		ArtifactID: value.ArtifactID,
		Revision:   basesession.Revision(value.Revision),
		Digest:     value.Digest,
	}
}

func attachmentHandleKey(
	value attachmentRuntime.AttachmentHandle,
) string {
	return "attachment:" +
		string(value.AttachmentID) + ":" +
		string(value.SnapshotID)
}

func sessionArtifactReference(
	value artifactModel.ArtifactRef,
) basesession.ArtifactReference {
	return basesession.ArtifactReference{
		RootID:     string(value.RootID),
		ArtifactID: string(value.ArtifactID),
	}
}

func resolvedArtifact(
	value artifactModel.ArtifactRef,
	revision uint64,
	digest cryptoutil.Digest,
) *basesession.ResolvedArtifact {
	return &basesession.ResolvedArtifact{
		RootID:     string(value.RootID),
		ArtifactID: string(value.ArtifactID),
		Revision:   basesession.Revision(revision),
		Digest:     string(digest),
	}
}

func resolvedArtifactWithDetails(
	value artifactModel.ArtifactRef,
	revision uint64,
	digest cryptoutil.Digest,
	displayName string,
	description string,
	sourceLocation string,
	sourceLocations []string,
) *basesession.ResolvedArtifact {
	output := resolvedArtifact(value, revision, digest)
	output.DisplayName = strings.TrimSpace(displayName)
	output.Description = strings.TrimSpace(description)
	output.SourceLocation = strings.TrimSpace(sourceLocation)

	for _, location := range sourceLocations {
		if location = strings.TrimSpace(location); location != "" {
			output.SourceLocations = append(output.SourceLocations, location)
		}
	}
	if len(output.SourceLocations) == 0 && output.SourceLocation != "" {
		output.SourceLocations = []string{output.SourceLocation}
	}
	return output
}

func withResolvedArtifactDisplay(
	value *basesession.ResolvedArtifact,
	displayName string,
) *basesession.ResolvedArtifact {
	if value == nil || strings.TrimSpace(value.DisplayName) != "" {
		return value
	}
	copyValue := *value
	copyValue.DisplayName = strings.TrimSpace(displayName)
	return &copyValue
}

func requireSelectionPin(
	selection basesession.ArtifactSelection,
	used *basesession.ResolvedArtifact,
) error {
	if used == nil {
		return errors.New("resolved Artifact identity is unavailable")
	}
	if selection.ExpectedRevision != 0 &&
		selection.ExpectedRevision != uint64(used.Revision) {
		return errors.New("the selected version changed")
	}
	if selection.ExpectedDigest != "" &&
		selection.ExpectedDigest != used.Digest {
		return errors.New("selected Artifact definition changed")
	}
	return nil
}

// splitModelSystemPromptOverride keeps Model Artifact prompt defaults in the
// model-resolution layer while moving the explicit Session/Run prompt layer to
// the end of system-instruction composition.
func splitModelSystemPromptOverride(
	input basesession.ModelDefaultsOverride,
) (
	modelOverrides basesession.ModelDefaultsOverride,
	explicitSystemPrompt *string,
	clearModelSystemPrompt bool,
) {
	modelOverrides = input
	modelOverrides.SystemPrompt = nil
	modelOverrides.Clear = make(
		[]basesession.ModelDefaultField,
		0,
		len(input.Clear),
	)

	for _, field := range input.Clear {
		if field == basesession.ModelDefaultFieldSystemPrompt {
			clearModelSystemPrompt = true
			continue
		}
		modelOverrides.Clear = append(modelOverrides.Clear, field)
	}
	if len(modelOverrides.Clear) == 0 {
		modelOverrides.Clear = nil
	}

	if input.SystemPrompt != nil {
		value := *input.SystemPrompt
		explicitSystemPrompt = &value
	}

	return modelOverrides, explicitSystemPrompt, clearModelSystemPrompt
}

func insertGeneratedInstructions(
	base []instructionContribution,
	generated []instructionContribution,
) []instructionContribution {
	if len(generated) == 0 {
		return base
	}

	output := append([]instructionContribution(nil), base...)
	for _, contribution := range generated {
		insertAt := len(output)
		for index := range output {
			if instructionOwnerOrder(output[index].owner) >
				instructionOwnerOrder(contribution.owner) {
				insertAt = index
				break
			}
		}

		output = append(output, instructionContribution{})
		copy(output[insertAt+1:], output[insertAt:])
		output[insertAt] = contribution
	}
	return output
}

func instructionOwnerOrder(owner basesession.ConfigurationOwner) int {
	switch owner {
	case basesession.ConfigurationOwnerPlatform,
		basesession.ConfigurationOwnerModel:
		return 0
	case basesession.ConfigurationOwnerAgent:
		return 1
	case basesession.ConfigurationOwnerWorkspace:
		return 2
	case basesession.ConfigurationOwnerSession,
		basesession.ConfigurationOwnerRun,
		basesession.ConfigurationOwnerUser:
		return 3
	default:
		return 4
	}
}

func modelRequestPatch(
	input basesession.ModelDefaultsOverride,
) (*modelruntime.RuntimeRequestPatch, error) {
	raw, err := jsonutil.MarshalCanonicalObject(
		input,
		storeSpec.MaxDefinitionBodyBytes,
	)
	if err != nil {
		return nil, err
	}
	return modelruntime.RuntimeRequestPatchFromJSON(raw)
}

func appendSystemPrompt(base string, values ...string) string {
	parts := make([]string, 0, len(values)+1)
	if strings.TrimSpace(base) != "" {
		parts = append(parts, strings.TrimSpace(base))
	}
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			parts = append(parts, strings.TrimSpace(value))
		}
	}
	return strings.Join(parts, "\n\n")
}

func preparedOperationFingerprint(
	request basesession.ModelOperationPreparationRequest,
	summary basesession.OperationResolutionSummary,
	skills []basesession.ArtifactReference,
	tools []inferenceSpec.ToolChoice,
) (string, error) {
	raw, err := jsonutil.MarshalCanonicalObject(
		struct {
			SessionID            basesession.SessionID                  `json:"sessionID"`
			TurnID               basesession.TurnID                     `json:"turnID"`
			OperationID          basesession.ModelOperationID           `json:"operationID"`
			ContinuationRevision basesession.Revision                   `json:"continuationRevision"`
			Summary              basesession.OperationResolutionSummary `json:"summary"`
			Skills               []basesession.ArtifactReference        `json:"skills"`
			Tools                []inferenceSpec.ToolChoice             `json:"tools"`
		}{
			SessionID:            request.SessionID,
			TurnID:               request.TurnID,
			OperationID:          request.OperationID,
			ContinuationRevision: request.ContinuationRevision,
			Summary:              summary,
			Skills:               skills,
			Tools:                tools,
		},
		storeSpec.MaxDefinitionBytes,
	)
	if err != nil {
		return "", err
	}
	return string(cryptoutil.DigestBytes(raw)), nil
}

// marshalProviderDebugDetails snapshots inference-go's opaque debugger result
// as JSON at the inference-to-Session boundary.
//
// Session state must be JSON/checkpoint safe and must not retain provider
// package-specific pointers or mutable maps. A JSON snapshot also ensures each
// ModelOperation owns its own immutable per-call debug payload.
func marshalProviderDebugDetails(
	value any,
) (jsonutil.CanonicalValue, error) {
	if value == nil {
		return nil, nil
	}

	raw, err := jsonutil.EncodeToJSONRaw(value)
	if err != nil {
		return nil, fmt.Errorf("marshal provider debug details: %w", err)
	}
	return jsonutil.CanonicalValueFrom(raw)
}

func operationPreparationError(
	code string,
	message string,
	summary basesession.OperationResolutionSummary,
	cause error,
) error {
	return &basesession.OperationPreparationFailureError{
		Code:    code,
		Message: message,
		Summary: summary,
		Cause:   cause,
	}
}
