package workflowsession

import (
	"errors"
	"slices"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// WorkflowTargetTransport is the target-domain transport contract prepared
// before Workflow Runtime creates WorkItems or child ProgramFrames.
type WorkflowTargetTransport struct {
	Modes             []WorkflowCallMode `json:"modes"`
	ContextForms      []string           `json:"contextForms,omitempty"`
	InputPorts        bool               `json:"inputPorts"`
	FinalOutputPorts  bool               `json:"finalOutputPorts"`
	StreamOutputPorts bool               `json:"streamOutputPorts"`
}

// ProviderManagedToolChoice is one SDK Tool choice owned by a typed Model
// request plan. It cannot be lowered to a local Tool WorkItem.
type ProviderManagedToolChoice struct {
	Artifact           basesession.ArtifactPin `json:"artifact"`
	Type               string                  `json:"type"`
	InputSchema        jsonutil.CanonicalValue `json:"inputSchema"`
	UserArgumentSchema jsonutil.CanonicalValue `json:"userArgumentSchema,omitempty"`
	Configuration      jsonutil.CanonicalValue `json:"configuration,omitempty"`
	Call               ToolCall                `json:"call"`
}

// ProviderManagedToolTarget identifies the typed Model child plan that owns a
// provider SDK Tool Artifact.
type ProviderManagedToolTarget struct {
	OwnerModel basesession.ArtifactPin   `json:"ownerModel"`
	Choice     ProviderManagedToolChoice `json:"choice"`
}

// WorkflowRequirementFact records a root Workflow requirement separately from
// callable targets. It is never inserted into WorkflowProgram.Targets.
type WorkflowRequirementFact struct {
	Name           string                   `json:"name"`
	Kind           WorkflowTargetKind       `json:"kind"`
	Artifact       *basesession.ArtifactPin `json:"artifact,omitempty"`
	BindingID      string                   `json:"bindingID,omitempty"`
	BindingVersion string                   `json:"bindingVersion,omitempty"`
}

// PreparedContributionKind identifies a durable source-pinned contribution
// category. It is shared by normal Session setup and Workflow setup.
type PreparedContributionKind string

const (
	PreparedContributionKindModel           PreparedContributionKind = "model"
	PreparedContributionKindAgent           PreparedContributionKind = "agent"
	PreparedContributionKindWorkspace       PreparedContributionKind = "workspace"
	PreparedContributionKindWorkspacePrompt PreparedContributionKind = "workspacePrompt"
	PreparedContributionKindText            PreparedContributionKind = "text"
	PreparedContributionKindTool            PreparedContributionKind = "tool"
	PreparedContributionKindSkill           PreparedContributionKind = "skill"
	PreparedContributionKindMCP             PreparedContributionKind = "mcp"
)

type PreparedContributionOrder struct {
	Kind  PreparedContributionKind       `json:"kind"`
	Key   string                         `json:"key"`
	Owner basesession.ConfigurationOwner `json:"owner"`
}

type WorkflowPreparedWorkspacePrompt struct {
	Instructions string `json:"instructions"`
	UserContext  string `json:"userContext"`
}

// WorkflowPreparedText records immutable Text content and source identity.
// Binding can use this captured value without resolving a current Agent or
// Workspace contribution graph.
type WorkflowPreparedText struct {
	Artifact basesession.ArtifactPin        `json:"artifact"`
	Insert   TextDispatchInsert             `json:"insert"`
	Content  string                         `json:"content,omitempty"`
	Label    string                         `json:"label,omitempty"`
	Owner    basesession.ConfigurationOwner `json:"owner"`
	Included bool                           `json:"included"`
}

type WorkflowPreparedTool struct {
	Artifact      basesession.ArtifactPin        `json:"artifact"`
	UserArguments jsonutil.CanonicalValue        `json:"userArguments,omitempty"`
	AutoExecute   *bool                          `json:"autoExecute,omitempty"`
	Owner         basesession.ConfigurationOwner `json:"owner"`
}

type WorkflowPreparedSkill struct {
	Artifact           basesession.ArtifactPin        `json:"artifact"`
	Enabled            bool                           `json:"enabled,omitempty"`
	Active             bool                           `json:"active,omitempty"`
	Instructions       bool                           `json:"instructions,omitempty"`
	InstructionContent string                         `json:"instructionContent,omitempty"`
	Owner              basesession.ConfigurationOwner `json:"owner"`
}

type WorkflowPreparedMCP struct {
	Server                    basesession.ArtifactPin                    `json:"server"`
	IncludeServerInstructions bool                                       `json:"includeServerInstructions,omitempty"`
	ToolExposure              basesession.MCPToolExposure                `json:"toolExposure"`
	Tools                     []basesession.MCPToolSelection             `json:"tools,omitempty"`
	Resources                 []basesession.MCPResourceSelection         `json:"resources,omitempty"`
	ResourceTemplates         []basesession.MCPResourceTemplateSelection `json:"resourceTemplates,omitempty"`
	Prompts                   []basesession.MCPPromptSelection           `json:"prompts,omitempty"`
	Owner                     basesession.ConfigurationOwner             `json:"owner"`

	Prepared        bool               `json:"prepared,omitempty"`
	DiscoveryDigest string             `json:"discoveryDigest,omitempty"`
	ServerDisplay   string             `json:"serverDisplay,omitempty"`
	Context         []string           `json:"context,omitempty"`
	PreparedTools   []ToolDispatchPlan `json:"preparedTools,omitempty"`
}

// PreparedContributionPlan is the neutral domain-owned, source-pinned
// contribution contract. It contains no client, credential, Artifact Store
// handle, callback, or provider request.
//
// Runtime retains this semantic value for Workflow Model and Agent child
// calls. Normal Session setup consumes the same contract before it builds an
// immutable ModelDispatchPlan.
type PreparedContributionPlan struct {
	Model                    *basesession.ArtifactPin         `json:"model,omitempty"`
	Agent                    *basesession.ArtifactPin         `json:"agent,omitempty"`
	Workspace                *basesession.ArtifactPin         `json:"workspace,omitempty"`
	IncludeModelSystemPrompt *bool                            `json:"includeModelSystemPrompt,omitempty"`
	Texts                    []WorkflowPreparedText           `json:"texts,omitempty"`
	Tools                    []WorkflowPreparedTool           `json:"tools,omitempty"`
	Skills                   []WorkflowPreparedSkill          `json:"skills,omitempty"`
	MCP                      []WorkflowPreparedMCP            `json:"mcp,omitempty"`
	WorkspaceInstructions    []basesession.Instruction        `json:"workspaceInstructions,omitempty"`
	WorkspaceContext         []string                         `json:"workspaceContext,omitempty"`
	WorkspacePrompt          *WorkflowPreparedWorkspacePrompt `json:"workspacePrompt,omitempty"`
	ContributionOrder        []PreparedContributionOrder      `json:"contributionOrder,omitempty"`
	WorkspacePromptPrepared  bool                             `json:"workspacePromptPrepared,omitempty"`
	OwnerProvenance          basesession.ConfigurationOwner   `json:"ownerProvenance,omitempty"`
}

// WorkflowPreparedInvocation remains the Workflow-facing name for the
// neutral PreparedContributionPlan. It is an alias, not a second contract.
type WorkflowPreparedInvocation = PreparedContributionPlan

func PreparedContributionKey(
	kind PreparedContributionKind,
	pin basesession.ArtifactPin,
) string {
	return string(kind) + ":" + pin.RootID + ":" + pin.ArtifactID
}

func PreparedWorkspacePromptKey(pin basesession.ArtifactPin) string {
	return string(PreparedContributionKindWorkspacePrompt) + ":" +
		pin.RootID + ":" + pin.ArtifactID
}

// LLMToolOrigin preserves immutable invocation facts for Tool WorkItems that
// result from an LLM output. Tool binders must use this value rather than
// current Session defaults.
type LLMToolOrigin struct {
	OriginWorkItemID  WorkItemID `json:"originWorkItemID"`
	TargetFingerprint string     `json:"targetFingerprint"`
	PlanReference     string     `json:"planReference,omitempty"`

	// Plan is retained only for documents created before canonical origin-plan
	// references. New Tool WorkItems contain PlanReference and resolve the
	// canonical immutable plan from their origin LLM WorkItem.
	Plan *ModelDispatchPlan `json:"plan,omitempty"`
}

func (v ProviderManagedToolChoice) Validate() error {
	if err := validatePin(v.Artifact); err != nil {
		return err
	}
	if err := validateID("provider-managed tool type", v.Type); err != nil {
		return err
	}
	if len(v.InputSchema) == 0 || !v.InputSchema.Valid() {
		return errors.New("provider-managed tool input schema is invalid")
	}
	if len(v.UserArgumentSchema) != 0 &&
		!v.UserArgumentSchema.Valid() {
		return errors.New(
			"provider-managed tool user argument schema is invalid",
		)
	}
	if len(v.Configuration) != 0 && !v.Configuration.Valid() {
		return errors.New("provider-managed tool configuration is invalid")
	}
	if len(v.Configuration) != 0 && len(v.UserArgumentSchema) == 0 {
		return errors.New(
			"provider-managed tool configuration has no user argument schema",
		)
	}
	if err := v.Call.Validate(); err != nil {
		return err
	}
	if v.Call.Binding.Kind != basesession.ToolBindingKindProvider {
		return errors.New("provider-managed tool choice has a local binding")
	}
	return nil
}

func (v ProviderManagedToolTarget) Validate() error {
	if err := validatePin(v.OwnerModel); err != nil {
		return err
	}
	return v.Choice.Validate()
}

func (v WorkflowRequirementFact) Validate() error {
	if err := validateID("workflow requirement name", v.Name); err != nil {
		return err
	}
	switch v.Kind {
	case WorkflowTargetModel,
		WorkflowTargetAgent,
		WorkflowTargetTool,
		WorkflowTargetMCPTool,
		WorkflowTargetWorkflow,
		WorkflowTargetProviderTool:
		if v.Artifact == nil ||
			v.BindingID != "" ||
			v.BindingVersion != "" {
			return errors.New(
				"artifact-backed workflow requirement is invalid",
			)
		}
		return validatePin(*v.Artifact)

	case WorkflowTargetService, WorkflowTargetActivity:
		if v.Artifact != nil {
			return errors.New(
				"registered-binding workflow requirement contains an Artifact",
			)
		}
		if err := validateID("workflow requirement binding ID", v.BindingID); err != nil {
			return err
		}
		return validateID(
			"workflow requirement binding version",
			v.BindingVersion,
		)

	default:
		return errors.New("workflow requirement has an unsupported target kind")
	}
}

func (v LLMToolOrigin) Validate() error {
	if err := validateID(
		"llm tool origin work item ID",
		string(v.OriginWorkItemID),
	); err != nil {
		return err
	}
	if err := validateID(
		"llm tool origin target fingerprint",
		v.TargetFingerprint,
	); err != nil {
		return err
	}
	if v.Plan == nil && v.PlanReference == "" {
		return errors.New("llm tool origin has no immutable invocation plan")
	}
	if v.Plan != nil {
		return v.Plan.Validate()
	}
	return validateID("llm tool origin plan reference", v.PlanReference)
}

func (v PreparedContributionPlan) Validate() error {
	for _, pin := range []*basesession.ArtifactPin{v.Model, v.Agent, v.Workspace} {
		if pin != nil {
			if err := validatePin(*pin); err != nil {
				return err
			}
		}
	}
	for _, value := range v.Texts {
		if err := value.Validate(); err != nil {
			return err
		}
	}
	for _, value := range v.Tools {
		if err := value.Validate(); err != nil {
			return err
		}
	}
	for _, value := range v.Skills {
		if err := value.Validate(); err != nil {
			return err
		}
	}
	for _, value := range v.MCP {
		if err := value.Validate(); err != nil {
			return err
		}
	}
	if v.WorkspacePromptPrepared && v.WorkspacePrompt == nil {
		return errors.New(
			"prepared workspace prompt marker has no immutable prompt facts",
		)
	}
	if v.WorkspacePrompt != nil && !v.WorkspacePromptPrepared {
		return errors.New(
			"prepared workspace prompt facts have no prepared marker",
		)
	}
	if v.WorkspacePromptPrepared && v.Workspace == nil {
		return errors.New(
			"prepared workspace prompt facts have no workspace artifact pin",
		)
	}
	seenOrder := make(map[string]struct{}, len(v.ContributionOrder))
	for _, value := range v.ContributionOrder {
		if err := value.Validate(); err != nil {
			return err
		}
		key := string(value.Kind) + "\x00" + value.Key
		if _, duplicate := seenOrder[key]; duplicate {
			return errors.New("prepared contribution order is duplicated")
		}
		seenOrder[key] = struct{}{}
	}
	for _, duplicate := range [][]basesession.ArtifactPin{
		preparedInvocationTextPins(v.Texts),
		preparedInvocationToolPins(v.Tools),
		preparedInvocationSkillPins(v.Skills),
		preparedInvocationMCPPins(v.MCP),
	} {
		seen := make(map[string]struct{}, len(duplicate))
		for _, pin := range duplicate {
			key := pin.RootID + "\x00" + pin.ArtifactID
			if _, found := seen[key]; found {
				return errors.New("prepared workflow invocation contribution is duplicated")
			}
			seen[key] = struct{}{}
		}
	}
	for _, instruction := range v.WorkspaceInstructions {
		if strings.TrimSpace(instruction.Content) == "" {
			return errors.New("prepared workflow workspace instruction is empty")
		}
	}
	for _, contextValue := range v.WorkspaceContext {
		if strings.TrimSpace(contextValue) == "" {
			return errors.New("prepared workflow workspace context is empty")
		}
	}
	return nil
}

func (v PreparedContributionOrder) Validate() error {
	switch v.Kind {
	case PreparedContributionKindModel,
		PreparedContributionKindAgent,
		PreparedContributionKindWorkspace,
		PreparedContributionKindWorkspacePrompt,
		PreparedContributionKindText,
		PreparedContributionKindTool,
		PreparedContributionKindSkill,
		PreparedContributionKindMCP:
	default:
		return errors.New("prepared contribution kind is invalid")
	}
	if err := validateID("prepared contribution key", v.Key); err != nil {
		return err
	}
	switch v.Owner {
	case "",
		basesession.ConfigurationOwnerModel,
		basesession.ConfigurationOwnerAgent,
		basesession.ConfigurationOwnerWorkspace,
		basesession.ConfigurationOwnerSession,
		basesession.ConfigurationOwnerInvocation,
		basesession.ConfigurationOwnerUser:
		return nil
	default:
		return errors.New("prepared contribution owner is invalid")
	}
}

func (v WorkflowPreparedText) Validate() error {
	if err := validatePin(v.Artifact); err != nil {
		return err
	}
	switch v.Insert {
	case TextDispatchInsertInstructions, TextDispatchInsertUserMessage:
	default:
		return errors.New("prepared text contribution insert is invalid")
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindText,
		Key:   PreparedContributionKey(PreparedContributionKindText, v.Artifact),
		Owner: v.Owner,
	}.Validate()
}

func (v WorkflowPreparedTool) Validate() error {
	if err := validatePin(v.Artifact); err != nil {
		return err
	}
	if len(v.UserArguments) != 0 && !v.UserArguments.Valid() {
		return errors.New("prepared tool contribution user arguments are invalid")
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindTool,
		Key:   PreparedContributionKey(PreparedContributionKindTool, v.Artifact),
		Owner: v.Owner,
	}.Validate()
}

func (v WorkflowPreparedSkill) Validate() error {
	if err := validatePin(v.Artifact); err != nil {
		return err
	}
	if !v.Instructions && v.InstructionContent != "" {
		return errors.New(
			"prepared non-instruction skill has instruction content",
		)
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindSkill,
		Key:   PreparedContributionKey(PreparedContributionKindSkill, v.Artifact),
		Owner: v.Owner,
	}.Validate()
}

func (v WorkflowPreparedMCP) Validate() error {
	if err := validatePin(v.Server); err != nil {
		return err
	}
	switch v.ToolExposure {
	case basesession.MCPToolExposureNone, basesession.MCPToolExposureAll, basesession.MCPToolExposureSelected:
	default:
		return errors.New("prepared workflow mcp exposure is invalid")
	}
	if v.Prepared {
		if err := validateID(
			"prepared workflow mcp discovery digest",
			v.DiscoveryDigest,
		); err != nil {
			return err
		}
		if err := validateDispatchTools(v.PreparedTools); err != nil {
			return err
		}
		for _, tool := range v.PreparedTools {
			if tool.ProviderManaged ||
				tool.Call.Binding.Kind != basesession.ToolBindingKindMCP ||
				tool.Call.Binding.MCP == nil ||
				tool.Call.Binding.MCP.ServerArtifact == nil ||
				*tool.Call.Binding.MCP.ServerArtifact != v.Server ||
				len(tool.Choice) == 0 {
				return errors.New(
					"prepared workflow mcp tool does not match its server pin",
				)
			}
		}
		for _, value := range v.Context {
			if strings.TrimSpace(value) == "" {
				return errors.New(
					"prepared workflow mcp context is empty",
				)
			}
		}
	} else if v.DiscoveryDigest != "" ||
		v.ServerDisplay != "" ||
		len(v.Context) != 0 ||
		len(v.PreparedTools) != 0 {
		return errors.New(
			"unprepared workflow mcp contribution contains prepared facts",
		)
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindMCP,
		Key:   PreparedContributionKey(PreparedContributionKindMCP, v.Server),
		Owner: v.Owner,
	}.Validate()
}

func preparedInvocationTextPins(values []WorkflowPreparedText) []basesession.ArtifactPin {
	output := make([]basesession.ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Artifact)
	}
	return output
}

func preparedInvocationToolPins(values []WorkflowPreparedTool) []basesession.ArtifactPin {
	output := make([]basesession.ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Artifact)
	}
	return output
}

func preparedInvocationSkillPins(values []WorkflowPreparedSkill) []basesession.ArtifactPin {
	output := make([]basesession.ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Artifact)
	}
	return output
}

func preparedInvocationMCPPins(values []WorkflowPreparedMCP) []basesession.ArtifactPin {
	output := make([]basesession.ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Server)
	}
	return output
}

func cloneModelDispatchPlan(
	value *ModelDispatchPlan,
) *ModelDispatchPlan {
	if value == nil {
		return nil
	}
	output := jsonutil.CloneJSONInValue(*value)
	return &output
}

// LLMToolOriginForWorkItem creates the immutable origin facts that are copied
// into every local Tool WorkItem emitted by this LLM WorkItem.
func LLMToolOriginForWorkItem(
	item WorkItem,
) (*LLMToolOrigin, error) {
	if item.Type != WorkItemTypeLLM || item.Input.LLM == nil {
		return nil, errors.New("tool origin work item is not an llm work item")
	}
	if item.Binding == nil {
		return nil, errors.New("llm work item has no durable semantic binding")
	}

	origin := &LLMToolOrigin{
		OriginWorkItemID:  item.ID,
		TargetFingerprint: item.Binding.TargetFingerprint,
		PlanReference:     "workitem:" + string(item.ID),
	}
	if err := origin.Validate(); err != nil {
		return nil, err
	}
	return origin, nil
}

// LLMOriginPlan resolves the canonical immutable ModelDispatchPlan retained
// by the originating LLM WorkItem. It never uses current Session defaults.
func LLMOriginPlan(
	session Session,
	origin LLMToolOrigin,
) (*ModelDispatchPlan, error) {
	if origin.Plan != nil {
		return cloneModelDispatchPlan(origin.Plan), nil
	}
	for _, execution := range session.Executions {
		for _, item := range execution.WorkItems {
			if item.ID != origin.OriginWorkItemID ||
				item.Type != WorkItemTypeLLM ||
				item.Binding == nil ||
				item.Binding.Plan == nil {
				continue
			}
			if origin.PlanReference != "" &&
				origin.PlanReference != "workitem:"+string(item.ID) {
				return nil, errors.New(
					"llm tool origin plan reference differs from its origin work item",
				)
			}
			if item.Binding.TargetFingerprint != origin.TargetFingerprint {
				return nil, errors.New(
					"llm tool origin target fingerprint differs from its origin work item",
				)
			}
			return cloneModelDispatchPlan(item.Binding.Plan), nil
		}
	}
	return nil, errors.New("llm tool origin plan is unavailable")
}

func (v WorkflowTargetTransport) Validate() error {
	if len(v.Modes) == 0 {
		return errors.New("workflow target transport has no supported mode")
	}
	seenModes := make(map[WorkflowCallMode]struct{}, len(v.Modes))
	for _, mode := range v.Modes {
		switch mode {
		case WorkflowCallModeInvoke, WorkflowCallModeStart, WorkflowCallModeHandoff:
		default:
			return errors.New("workflow target transport mode is invalid")
		}
		if _, duplicate := seenModes[mode]; duplicate {
			return errors.New("workflow target transport mode is duplicated")
		}
		seenModes[mode] = struct{}{}
	}
	return nil
}

func (v WorkflowTargetTransport) SupportsMode(mode WorkflowCallMode) bool {
	return slices.Contains(v.Modes, mode)
}

func cloneLLMToolOrigin(value *LLMToolOrigin) *LLMToolOrigin {
	if value == nil {
		return nil
	}
	output := *value
	output.Plan = cloneModelDispatchPlan(value.Plan)
	output.PlanReference = value.PlanReference
	return &output
}
