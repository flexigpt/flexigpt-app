package basesession

import (
	"errors"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// PreparedContributionKind identifies a source-pinned contribution captured
// before an externally owned Base Turn is admitted.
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
	Kind  PreparedContributionKind `json:"kind"`
	Key   string                   `json:"key"`
	Owner ConfigurationOwner       `json:"owner"`
}

type PreparedTextInsert string

const (
	PreparedTextInsertInstructions PreparedTextInsert = "instructions"
	PreparedTextInsertUserMessage  PreparedTextInsert = "user-message"
)

type PreparedTextContribution struct {
	Artifact ArtifactPin        `json:"artifact"`
	Insert   PreparedTextInsert `json:"insert"`
	Content  string             `json:"content,omitempty"`
	Label    string             `json:"label,omitempty"`
	Owner    ConfigurationOwner `json:"owner"`
	Included bool               `json:"included"`
}

type PreparedToolContribution struct {
	Artifact      ArtifactPin             `json:"artifact"`
	UserArguments jsonutil.CanonicalValue `json:"userArguments,omitempty"`
	AutoExecute   *bool                   `json:"autoExecute,omitempty"`
	Owner         ConfigurationOwner      `json:"owner"`
}

type PreparedSkillContribution struct {
	Artifact           ArtifactPin        `json:"artifact"`
	Enabled            bool               `json:"enabled,omitempty"`
	Active             bool               `json:"active,omitempty"`
	Instructions       bool               `json:"instructions,omitempty"`
	InstructionContent string             `json:"instructionContent,omitempty"`
	Owner              ConfigurationOwner `json:"owner"`
}

// PreparedMCPContribution carries captured discovery and provider Tool facts.
// It contains no client, credential, authorization token, or connection.
type PreparedMCPContribution struct {
	Server                    ArtifactPin                    `json:"server"`
	IncludeServerInstructions bool                           `json:"includeServerInstructions,omitempty"`
	ToolExposure              MCPToolExposure                `json:"toolExposure"`
	Tools                     []MCPToolSelection             `json:"tools,omitempty"`
	Resources                 []MCPResourceSelection         `json:"resources,omitempty"`
	ResourceTemplates         []MCPResourceTemplateSelection `json:"resourceTemplates,omitempty"`
	Prompts                   []MCPPromptSelection           `json:"prompts,omitempty"`
	Owner                     ConfigurationOwner             `json:"owner"`

	Prepared        bool                 `json:"prepared,omitempty"`
	DiscoveryDigest string               `json:"discoveryDigest,omitempty"`
	ServerDisplay   string               `json:"serverDisplay,omitempty"`
	Context         []string             `json:"context,omitempty"`
	PreparedTools   []PreparedToolChoice `json:"preparedTools,omitempty"`
}

// PreparedContributionPlan is the source-pinned input to a Base interaction.
// Workflow setup creates it. BaseSession owns its conversion into an admitted
// invocation configuration and captured provider Tool choices.
type PreparedContributionPlan struct {
	Model                    *ArtifactPin                `json:"model,omitempty"`
	Agent                    *ArtifactPin                `json:"agent,omitempty"`
	Workspace                *ArtifactPin                `json:"workspace,omitempty"`
	IncludeModelSystemPrompt *bool                       `json:"includeModelSystemPrompt,omitempty"`
	Texts                    []PreparedTextContribution  `json:"texts,omitempty"`
	Tools                    []PreparedToolContribution  `json:"tools,omitempty"`
	Skills                   []PreparedSkillContribution `json:"skills,omitempty"`
	MCP                      []PreparedMCPContribution   `json:"mcp,omitempty"`
	WorkspaceInstructions    []Instruction               `json:"workspaceInstructions,omitempty"`
	WorkspaceContext         []string                    `json:"workspaceContext,omitempty"`
	Diagnostics              []ResolutionDiagnostic      `json:"diagnostics,omitempty"`
	ContributionOrder        []PreparedContributionOrder `json:"contributionOrder,omitempty"`
}

func PreparedContributionKey(
	kind PreparedContributionKind,
	pin ArtifactPin,
) string {
	return string(kind) + ":" + pin.RootID + ":" + pin.ArtifactID
}

func PreparedWorkspacePromptKey(pin ArtifactPin) string {
	return string(PreparedContributionKindWorkspacePrompt) +
		":" + pin.RootID + ":" + pin.ArtifactID
}

func (v PreparedContributionPlan) Validate() error {
	for _, pin := range []*ArtifactPin{v.Model, v.Agent, v.Workspace} {
		if pin != nil {
			if err := ValidateArtifactPin(*pin); err != nil {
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

	for _, values := range [][]ArtifactPin{
		preparedTextPins(v.Texts),
		preparedToolPins(v.Tools),
		preparedSkillPins(v.Skills),
		preparedMCPPins(v.MCP),
	} {
		seen := make(map[string]struct{}, len(values))
		for _, pin := range values {
			key := pin.RootID + "\x00" + pin.ArtifactID
			if _, duplicate := seen[key]; duplicate {
				return errors.New(
					"prepared interaction contribution is duplicated",
				)
			}
			seen[key] = struct{}{}
		}
	}

	for _, instruction := range v.WorkspaceInstructions {
		if strings.TrimSpace(instruction.Content) == "" {
			return errors.New("prepared workspace instruction is empty")
		}
	}
	for _, contextValue := range v.WorkspaceContext {
		if strings.TrimSpace(contextValue) == "" {
			return errors.New("prepared workspace context is empty")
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
	if err := ValidateID("prepared contribution key", v.Key); err != nil {
		return err
	}
	switch v.Owner {
	case "",
		ConfigurationOwnerPlatform,
		ConfigurationOwnerModel,
		ConfigurationOwnerAgent,
		ConfigurationOwnerWorkspace,
		ConfigurationOwnerSession,
		ConfigurationOwnerInvocation,
		ConfigurationOwnerRun,
		ConfigurationOwnerUser:
		return nil
	default:
		return errors.New("prepared contribution owner is invalid")
	}
}

func (v PreparedTextContribution) Validate() error {
	if err := ValidateArtifactPin(v.Artifact); err != nil {
		return err
	}
	switch v.Insert {
	case PreparedTextInsertInstructions, PreparedTextInsertUserMessage:
	default:
		return errors.New("prepared text contribution insert is invalid")
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindText,
		Key:   PreparedContributionKey(PreparedContributionKindText, v.Artifact),
		Owner: v.Owner,
	}.Validate()
}

func (v PreparedToolContribution) Validate() error {
	if err := ValidateArtifactPin(v.Artifact); err != nil {
		return err
	}
	if len(v.UserArguments) != 0 && !v.UserArguments.Valid() {
		return errors.New("prepared Tool contribution arguments are invalid")
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindTool,
		Key:   PreparedContributionKey(PreparedContributionKindTool, v.Artifact),
		Owner: v.Owner,
	}.Validate()
}

func (v PreparedSkillContribution) Validate() error {
	if err := ValidateArtifactPin(v.Artifact); err != nil {
		return err
	}
	if !v.Instructions && v.InstructionContent != "" {
		return errors.New(
			"prepared non-instruction Skill has instruction content",
		)
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindSkill,
		Key:   PreparedContributionKey(PreparedContributionKindSkill, v.Artifact),
		Owner: v.Owner,
	}.Validate()
}

func (v PreparedMCPContribution) Validate() error {
	if err := ValidateArtifactPin(v.Server); err != nil {
		return err
	}
	switch v.ToolExposure {
	case MCPToolExposureNone, MCPToolExposureAll, MCPToolExposureSelected:
	default:
		return errors.New("prepared MCP Tool exposure is invalid")
	}
	if v.Prepared {
		if err := ValidateID(
			"prepared MCP discovery digest",
			v.DiscoveryDigest,
		); err != nil {
			return err
		}
		for _, tool := range v.PreparedTools {
			if err := tool.Validate(); err != nil {
				return err
			}
			if tool.Proposal.Binding.Kind != ToolBindingKindMCP ||
				len(tool.Proposal.Binding.Data) == 0 ||
				len(tool.Choice) == 0 {
				return errors.New(
					"prepared MCP Tool does not match its server pin",
				)
			}
		}
		for _, value := range v.Context {
			if strings.TrimSpace(value) == "" {
				return errors.New("prepared MCP context is empty")
			}
		}
	} else if v.DiscoveryDigest != "" ||
		v.ServerDisplay != "" ||
		len(v.Context) != 0 ||
		len(v.PreparedTools) != 0 {
		return errors.New(
			"unprepared MCP contribution contains prepared facts",
		)
	}
	return PreparedContributionOrder{
		Kind:  PreparedContributionKindMCP,
		Key:   PreparedContributionKey(PreparedContributionKindMCP, v.Server),
		Owner: v.Owner,
	}.Validate()
}

// ApplyPreparedContributionPlan lowers captured source facts into the one
// BaseSession invocation configuration. It does not resolve source graphs,
// discover MCP capabilities, or build another provider execution plan.
//
// ContributionOrder controls instruction and injected-context order. The
// fallback loops retain valid plans written before that ordering fact existed.
func ApplyPreparedContributionPlan(
	defaults InvocationDefaults,
	prepared PreparedContributionPlan,
) (InvocationDefaults, *CapturedInvocation, []string, error) {
	if prepared.Model == nil {
		return InvocationDefaults{}, nil, nil, errors.New(
			"prepared invocation has no model",
		)
	}
	if err := prepared.Validate(); err != nil {
		return InvocationDefaults{}, nil, nil, err
	}

	// The prepared plan is authoritative for every source-backed collection.
	// Keep inline instructions, request defaults, history, and metadata from
	// the captured invocation defaults. Rebuild Artifact-backed selections
	// only from the pinned plan below. This prevents Base setup from resolving
	// current Session, Agent, Workspace, or MCP selections again.
	model := prepared.Model.Selection()
	defaults.Model = &model
	defaults.Agent = nil
	defaults.Workspace = nil
	defaults.WorkspaceOverrides = WorkspaceSelectionOverrides{}
	defaults.InstructionArtifacts = nil
	defaults.ToolSelections = nil
	defaults.Skills = nil
	defaults.ActiveSkills = nil
	defaults.MCP = nil

	if prepared.IncludeModelSystemPrompt != nil &&
		!*prepared.IncludeModelSystemPrompt {
		defaults.ModelOverrides = MergeModelDefaultsOverride(
			defaults.ModelOverrides,
			ModelDefaultsOverride{
				Clear: []ModelDefaultField{
					ModelDefaultFieldSystemPrompt,
				},
			},
		)
	}

	captured := &CapturedInvocation{
		ContributionOrder: prepared.ContributionOrder,
		SourceDiagnostics: prepared.Diagnostics,
	}
	contextValues := make([]string, 0, len(prepared.WorkspaceContext))

	textByKey := make(map[string]int, len(prepared.Texts))
	toolByKey := make(map[string]int, len(prepared.Tools))
	skillByKey := make(map[string]int, len(prepared.Skills))
	mcpByKey := make(map[string]int, len(prepared.MCP))

	for index := range prepared.Texts {
		textByKey[PreparedContributionKey(
			PreparedContributionKindText,
			prepared.Texts[index].Artifact,
		)] = index
	}
	for index := range prepared.Tools {
		toolByKey[PreparedContributionKey(
			PreparedContributionKindTool,
			prepared.Tools[index].Artifact,
		)] = index
	}
	for index := range prepared.Skills {
		skillByKey[PreparedContributionKey(
			PreparedContributionKindSkill,
			prepared.Skills[index].Artifact,
		)] = index
	}
	for index := range prepared.MCP {
		mcpByKey[PreparedContributionKey(
			PreparedContributionKindMCP,
			prepared.MCP[index].Server,
		)] = index
	}

	appliedTexts := make(map[int]struct{}, len(prepared.Texts))
	appliedTools := make(map[int]struct{}, len(prepared.Tools))
	appliedSkills := make(map[int]struct{}, len(prepared.Skills))
	appliedMCP := make(map[int]struct{}, len(prepared.MCP))
	workspaceApplied := false

	appendText := func(index int) {
		if _, found := appliedTexts[index]; found {
			return
		}
		appliedTexts[index] = struct{}{}
		value := prepared.Texts[index]
		if !value.Included ||
			value.Insert != PreparedTextInsertInstructions ||
			value.Content == "" {
			return
		}
		defaults.SystemInstructions = append(
			defaults.SystemInstructions,
			Instruction{
				ID: "prepared-text:" + value.Artifact.RootID +
					":" + value.Artifact.ArtifactID,
				Label:   value.Label,
				Content: value.Content,
				Owner:   value.Owner,
			},
		)
	}
	appendTool := func(index int) {
		if _, found := appliedTools[index]; found {
			return
		}
		appliedTools[index] = struct{}{}
		value := prepared.Tools[index]
		defaults.ToolSelections = append(
			defaults.ToolSelections,
			ToolSelection{
				Artifact:      value.Artifact.Selection(),
				UserArguments: value.UserArguments,
				AutoExecute:   value.AutoExecute,
			},
		)
	}
	appendSkill := func(index int) {
		if _, found := appliedSkills[index]; found {
			return
		}
		appliedSkills[index] = struct{}{}
		value := prepared.Skills[index]
		selection := value.Artifact.Selection()
		if value.Instructions && value.InstructionContent != "" {
			defaults.SystemInstructions = append(
				defaults.SystemInstructions,
				Instruction{
					ID: "prepared-skill:" + value.Artifact.RootID +
						":" + value.Artifact.ArtifactID,
					Content: value.InstructionContent,
					Owner:   value.Owner,
				},
			)
			return
		}
		if value.Enabled {
			defaults.Skills = append(defaults.Skills, selection)
		}
		if value.Active {
			defaults.ActiveSkills = append(defaults.ActiveSkills, selection)
		}
	}
	appendMCP := func(index int) {
		if _, found := appliedMCP[index]; found {
			return
		}
		appliedMCP[index] = struct{}{}
		value := prepared.MCP[index]
		if value.Prepared {
			captured.ToolChoices = append(
				captured.ToolChoices,
				value.PreparedTools...,
			)
			contextValues = append(contextValues, value.Context...)
			return
		}
		defaults.MCP = append(defaults.MCP, MCPServerSelection{
			Server:                    value.Server.Selection(),
			IncludeServerInstructions: value.IncludeServerInstructions,
			ToolExposure:              value.ToolExposure,
			SelectedTools:             value.Tools,
			Resources:                 value.Resources,
			ResourceTemplates:         value.ResourceTemplates,
			Prompts:                   value.Prompts,
		})
	}
	appendWorkspace := func() {
		if workspaceApplied {
			return
		}
		workspaceApplied = true
		defaults.SystemInstructions = append(
			defaults.SystemInstructions,
			prepared.WorkspaceInstructions...,
		)
		contextValues = append(contextValues, prepared.WorkspaceContext...)
	}

	for _, ordered := range prepared.ContributionOrder {
		switch ordered.Kind {
		case PreparedContributionKindWorkspacePrompt:
			appendWorkspace()
		case PreparedContributionKindText:
			if index, found := textByKey[ordered.Key]; found {
				appendText(index)
			}
		case PreparedContributionKindTool:
			if index, found := toolByKey[ordered.Key]; found {
				appendTool(index)
			}
		case PreparedContributionKindSkill:
			if index, found := skillByKey[ordered.Key]; found {
				appendSkill(index)
			}
		case PreparedContributionKindMCP:
			if index, found := mcpByKey[ordered.Key]; found {
				appendMCP(index)
			}
		default:
		}
	}
	for index := range prepared.Texts {
		appendText(index)
	}
	for index := range prepared.Tools {
		appendTool(index)
	}
	for index := range prepared.Skills {
		appendSkill(index)
	}
	for index := range prepared.MCP {
		appendMCP(index)
	}
	appendWorkspace()

	if len(captured.ToolChoices) == 0 &&
		len(captured.ContributionOrder) == 0 &&
		len(captured.SourceDiagnostics) == 0 {
		captured = nil
	}
	return defaults, captured, contextValues, nil
}

func preparedTextPins(values []PreparedTextContribution) []ArtifactPin {
	output := make([]ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Artifact)
	}
	return output
}

func preparedToolPins(values []PreparedToolContribution) []ArtifactPin {
	output := make([]ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Artifact)
	}
	return output
}

func preparedSkillPins(values []PreparedSkillContribution) []ArtifactPin {
	output := make([]ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Artifact)
	}
	return output
}

func preparedMCPPins(values []PreparedMCPContribution) []ArtifactPin {
	output := make([]ArtifactPin, 0, len(values))
	for _, value := range values {
		output = append(output, value.Server)
	}
	return output
}
