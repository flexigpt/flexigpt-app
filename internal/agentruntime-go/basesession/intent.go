package basesession

import (
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type ConfigurationOwner string

const (
	ConfigurationOwnerPlatform   ConfigurationOwner = "platform"
	ConfigurationOwnerModel      ConfigurationOwner = "model"
	ConfigurationOwnerAgent      ConfigurationOwner = "agent"
	ConfigurationOwnerWorkspace  ConfigurationOwner = "workspace"
	ConfigurationOwnerSession    ConfigurationOwner = "session"
	ConfigurationOwnerInvocation ConfigurationOwner = "invocation"
	ConfigurationOwnerRun        ConfigurationOwner = "run"
	ConfigurationOwnerUser       ConfigurationOwner = "user"
)

type ResolutionState string

const (
	ResolutionStateIncluded    ResolutionState = "included"
	ResolutionStateExcluded    ResolutionState = "excluded"
	ResolutionStateUnavailable ResolutionState = "unavailable"
	ResolutionStateChanged     ResolutionState = "changed"
	ResolutionStateBlocked     ResolutionState = "blocked"
	ResolutionStateStale       ResolutionState = "stale"
)

type DiagnosticSeverity string

const (
	DiagnosticSeverityInfo    DiagnosticSeverity = "info"
	DiagnosticSeverityWarning DiagnosticSeverity = "warning"
	DiagnosticSeverityError   DiagnosticSeverity = "error"
)

type CollectionOverrideMode string

const (
	CollectionOverrideInherit CollectionOverrideMode = "inherit"
	CollectionOverrideAdd     CollectionOverrideMode = "add"
	CollectionOverrideRemove  CollectionOverrideMode = "remove"
	CollectionOverrideReplace CollectionOverrideMode = "replace"
)

type ActivityOverrideMode string

const (
	ActivityOverrideInherit    ActivityOverrideMode = "inherit"
	ActivityOverrideActivate   ActivityOverrideMode = "activate"
	ActivityOverrideDeactivate ActivityOverrideMode = "deactivate"
)

type CollectionPolicy struct {
	Mode    CollectionOverrideMode `json:"mode,omitempty"`
	Removed []string               `json:"removed,omitempty"`
}

type SessionCollectionPolicies struct {
	SystemInstructions   CollectionPolicy `json:"systemInstructions,omitzero"`
	InstructionArtifacts CollectionPolicy `json:"instructionArtifacts,omitzero"`
	ToolSelections       CollectionPolicy `json:"toolSelections,omitzero"`
	Skills               CollectionPolicy `json:"skills,omitzero"`
	ActiveSkills         CollectionPolicy `json:"activeSkills,omitzero"`
	MCP                  CollectionPolicy `json:"mcp,omitzero"`
}

type Instruction struct {
	ID        string             `json:"id"`
	Label     string             `json:"label,omitempty"`
	Content   string             `json:"content"`
	Owner     ConfigurationOwner `json:"owner,omitempty"`
	SourceKey string             `json:"sourceKey,omitempty"`
}

type InstructionSelection struct {
	Key      string             `json:"key,omitempty"`
	Artifact *ArtifactSelection `json:"artifact,omitempty"`
	Text     string             `json:"text,omitempty"`
	Label    string             `json:"label,omitempty"`
}

func (s InstructionSelection) CanonicalKey() string {
	if strings.TrimSpace(s.Key) != "" {
		return s.Key
	}
	if s.Artifact != nil {
		return s.Artifact.CanonicalKey()
	}
	if strings.TrimSpace(s.Label) != "" {
		return "inline:" + s.Label
	}
	return "inline:" + s.Text
}

type InstructionOverride struct {
	Key   string                 `json:"key"`
	Mode  CollectionOverrideMode `json:"mode"`
	Value *InstructionSelection  `json:"value,omitempty"`
}

type ToolSelectionIntent struct {
	Key           string                  `json:"key,omitempty"`
	Artifact      ArtifactSelection       `json:"artifact"`
	AutoExecute   *bool                   `json:"autoExecute,omitempty"`
	UserArguments jsonutil.CanonicalValue `json:"userArguments,omitempty"`
}

func (s ToolSelectionIntent) CanonicalKey() string {
	if strings.TrimSpace(s.Key) != "" {
		return s.Key
	}
	return s.Artifact.CanonicalKey()
}

type ToolOverride struct {
	Key   string                 `json:"key"`
	Mode  CollectionOverrideMode `json:"mode"`
	Value *ToolSelectionIntent   `json:"value,omitempty"`
}

type ArtifactOverride struct {
	Key   string                 `json:"key"`
	Mode  CollectionOverrideMode `json:"mode"`
	Value *ArtifactSelection     `json:"value,omitempty"`
}

type ActiveSkillOverride struct {
	Key   string               `json:"key"`
	Mode  ActivityOverrideMode `json:"mode"`
	Value *ArtifactSelection   `json:"value,omitempty"`
}

type MCPToolExposure string

const (
	MCPToolExposureNone     MCPToolExposure = "none"
	MCPToolExposureAll      MCPToolExposure = "all"
	MCPToolExposureSelected MCPToolExposure = "selected"
)

type MCPToolSelection struct {
	ToolName       string  `json:"toolName"`
	ExpectedDigest string  `json:"expectedDigest,omitempty"`
	ApprovalRule   *string `json:"approvalRule,omitempty"`
	ExecutionMode  *string `json:"executionMode,omitempty"`
}

type MCPResourceSelection struct {
	URI            string `json:"uri"`
	ExpectedDigest string `json:"expectedDigest,omitempty"`
}

type MCPResourceTemplateSelection struct {
	URITemplate    string            `json:"uriTemplate"`
	ExpectedDigest string            `json:"expectedDigest,omitempty"`
	Arguments      map[string]string `json:"arguments,omitempty"`
}

type MCPPromptSelection struct {
	PromptName     string            `json:"promptName"`
	ExpectedDigest string            `json:"expectedDigest,omitempty"`
	Arguments      map[string]string `json:"arguments,omitempty"`
}

type MCPServerSelection struct {
	Key                       string                         `json:"key,omitempty"`
	Server                    ArtifactSelection              `json:"server"`
	IncludeServerInstructions bool                           `json:"includeServerInstructions,omitempty"`
	ToolExposure              MCPToolExposure                `json:"toolExposure"`
	SelectedTools             []MCPToolSelection             `json:"selectedTools,omitempty"`
	Resources                 []MCPResourceSelection         `json:"resources,omitempty"`
	ResourceTemplates         []MCPResourceTemplateSelection `json:"resourceTemplates,omitempty"`
	Prompts                   []MCPPromptSelection           `json:"prompts,omitempty"`
}

func (s MCPServerSelection) CanonicalKey() string {
	if strings.TrimSpace(s.Key) != "" {
		return s.Key
	}
	return s.Server.CanonicalKey()
}

type MCPServerOverride struct {
	Key   string                 `json:"key"`
	Mode  CollectionOverrideMode `json:"mode"`
	Value *MCPServerSelection    `json:"value,omitempty"`
}

type WorkspaceSelectionOverrides struct {
	Context []ArtifactOverride  `json:"context,omitempty"`
	Skills  []ArtifactOverride  `json:"skills,omitempty"`
	MCP     []MCPServerOverride `json:"mcp,omitempty"`
}

func (s WorkspaceSelectionOverrides) Empty() bool {
	return len(s.Context) == 0 &&
		len(s.Skills) == 0 &&
		len(s.MCP) == 0
}

type WorkspaceSelectionIntent struct {
	Workspace ArtifactSelection   `json:"workspace"`
	Context   []ArtifactOverride  `json:"context,omitempty"`
	Skills    []ArtifactOverride  `json:"skills,omitempty"`
	MCP       []MCPServerOverride `json:"mcp,omitempty"`
}

type SessionConfiguration struct {
	Agent          *ArtifactSelection        `json:"agent,omitempty"`
	Workspace      *WorkspaceSelectionIntent `json:"workspace,omitempty"`
	Model          *ArtifactSelection        `json:"model,omitempty"`
	ModelOverrides ModelDefaultsOverride     `json:"modelOverrides,omitzero"`

	Instructions []InstructionOverride `json:"instructions,omitempty"`
	Tools        []ToolOverride        `json:"tools,omitempty"`
	Skills       []ArtifactOverride    `json:"skills,omitempty"`
	ActiveSkills []ActiveSkillOverride `json:"activeSkills,omitempty"`
	MCP          []MCPServerOverride   `json:"mcp,omitempty"`

	CollectionPolicies SessionCollectionPolicies `json:"collectionPolicies,omitzero"`

	History  HistorySelection        `json:"history,omitzero"`
	Metadata jsonutil.CanonicalValue `json:"metadata,omitempty"`
}

type AppContextContent struct {
	Type        string `json:"type"`
	Text        string `json:"text,omitempty"`
	URI         string `json:"uri,omitempty"`
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
	MIMEType    string `json:"mimeType,omitempty"`
	Data        []byte `json:"data,omitempty"`
	DisplayName string `json:"displayName,omitempty"`
}

type AppContextUpdate struct {
	AppInstanceID          AppInstanceID           `json:"appInstanceID"`
	ViewID                 AppViewID               `json:"viewID"`
	ServerID               string                  `json:"serverID"`
	ResourceURI            string                  `json:"resourceURI,omitempty"`
	Content                []AppContextContent     `json:"content,omitempty"`
	StructuredContent      jsonutil.CanonicalValue `json:"structuredContent,omitempty"`
	UpdatedAt              time.Time               `json:"updatedAt"`
	ServerDisplayName      string                  `json:"serverDisplayName,omitempty"`
	AppDisplayName         string                  `json:"appDisplayName,omitempty"`
	ContextLabel           string                  `json:"contextLabel,omitempty"`
	StructuredContentLabel string                  `json:"structuredContentLabel,omitempty"`
}

type WorkspaceContextOutcome string

const (
	WorkspaceContextOutcomeIncluded          WorkspaceContextOutcome = "included"
	WorkspaceContextOutcomePartiallyIncluded WorkspaceContextOutcome = "partiallyIncluded"
	WorkspaceContextOutcomeNotIncluded       WorkspaceContextOutcome = "notIncluded"
	WorkspaceContextOutcomeNotAllowed        WorkspaceContextOutcome = "notAllowed"
	WorkspaceContextOutcomeUnavailable       WorkspaceContextOutcome = "unavailable"
)

type MCPSelectionAvailability string

const (
	MCPSelectionAvailabilityAvailable   MCPSelectionAvailability = "available"
	MCPSelectionAvailabilityUnavailable MCPSelectionAvailability = "unavailable"
)

type SkillResolutionState struct {
	Enabled          bool `json:"enabled"`
	Active           bool `json:"active"`
	SessionAvailable bool `json:"sessionAvailable"`
}

type WorkspaceContextResolution struct {
	Outcome           WorkspaceContextOutcome `json:"outcome"`
	DiagnosticSummary string                  `json:"diagnosticSummary,omitempty"`
}

type MCPResolutionDetails struct {
	InstructionsIncluded bool                            `json:"instructionsIncluded"`
	Tools                []MCPToolResolution             `json:"tools,omitempty"`
	Resources            []MCPResourceResolution         `json:"resources,omitempty"`
	ResourceTemplates    []MCPResourceTemplateResolution `json:"resourceTemplates,omitempty"`
	Prompts              []MCPPromptResolution           `json:"prompts,omitempty"`
}

type MCPToolResolution struct {
	DisplayName  string                   `json:"displayName"`
	Description  string                   `json:"description,omitempty"`
	Availability MCPSelectionAvailability `json:"availability"`
}

type MCPResourceResolution struct {
	DisplayName  string                   `json:"displayName"`
	Description  string                   `json:"description,omitempty"`
	Availability MCPSelectionAvailability `json:"availability"`
}

type MCPResourceTemplateResolution struct {
	DisplayName  string                   `json:"displayName"`
	Description  string                   `json:"description,omitempty"`
	Availability MCPSelectionAvailability `json:"availability"`
}

type MCPPromptResolution struct {
	DisplayName  string                   `json:"displayName"`
	Description  string                   `json:"description,omitempty"`
	Availability MCPSelectionAvailability `json:"availability"`
}

type ResolutionDiagnostic struct {
	Severity DiagnosticSeverity `json:"severity"`
	Code     string             `json:"code"`
	Message  string             `json:"message"`
	Key      string             `json:"key,omitempty"`
}

type ResolvedArtifact struct {
	RootID          string   `json:"rootID"`
	ArtifactID      string   `json:"artifactID"`
	Revision        Revision `json:"revision,omitempty"`
	Digest          string   `json:"digest,omitempty"`
	DisplayName     string   `json:"displayName,omitempty"`
	Description     string   `json:"description,omitempty"`
	SourceLocation  string   `json:"sourceLocation,omitempty"`
	SourceLocations []string `json:"sourceLocations,omitempty"`
}

type ResolutionItem struct {
	Key              string                      `json:"key"`
	Kind             string                      `json:"kind"`
	Owner            ConfigurationOwner          `json:"owner"`
	State            ResolutionState             `json:"state"`
	Selected         *ArtifactSelection          `json:"selected,omitempty"`
	Used             *ResolvedArtifact           `json:"used,omitempty"`
	Reason           string                      `json:"reason,omitempty"`
	Skill            *SkillResolutionState       `json:"skill,omitempty"`
	WorkspaceContext *WorkspaceContextResolution `json:"workspaceContext,omitempty"`
	MCP              *MCPResolutionDetails       `json:"mcp,omitempty"`
}

type OperationResolutionSummary struct {
	Version           uint32                      `json:"version"`
	Agent             *ResolutionItem             `json:"agent,omitempty"`
	Workspace         *ResolutionItem             `json:"workspace,omitempty"`
	Model             *ResolutionItem             `json:"model,omitempty"`
	Instructions      []ResolutionItem            `json:"instructions,omitempty"`
	Tools             []ResolutionItem            `json:"tools,omitempty"`
	Skills            []ResolutionItem            `json:"skills,omitempty"`
	MCP               []ResolutionItem            `json:"mcp,omitempty"`
	Attachments       []ResolutionItem            `json:"attachments,omitempty"`
	Diagnostics       []ResolutionDiagnostic      `json:"diagnostics,omitempty"`
	ContributionOrder []PreparedContributionOrder `json:"contributionOrder,omitempty"`
}

type PreparationState string

const (
	PreparationStatePending  PreparationState = "pending"
	PreparationStatePrepared PreparationState = "prepared"
	PreparationStateFailed   PreparationState = "failed"
)

// ModelRuntimeIdentity is the display-safe provider and provider-model
// identity captured for one prepared operation. RuntimeConfiguration remains
// private because it can contain transport and credential-binding facts that
// are not part of a public chat presentation.
type ModelRuntimeIdentity struct {
	ProviderName string `json:"providerName,omitempty"`
	ModelName    string `json:"modelName,omitempty"`
}

type OperationPreparation struct {
	State           PreparationState           `json:"state"`
	Fingerprint     string                     `json:"fingerprint,omitempty"`
	PreparedAt      time.Time                  `json:"preparedAt,omitzero"`
	Resolution      OperationResolutionSummary `json:"resolution"`
	ModelIdentity   *ModelRuntimeIdentity      `json:"modelIdentity,omitempty"`
	EffectiveSkills []ArtifactReference        `json:"effectiveSkills,omitempty"`
	ActiveSkills    []ArtifactReference        `json:"activeSkills,omitempty"`

	// These values are a live prepared-request cache. SessionStore strips
	// them before persistence because provider input unions can contain
	// materialized attachment text or bytes. Recovery rebuilds them from
	// semantic messages, immutable attachment handles, captured pins, and
	// operation configuration.
	RuntimeConfiguration  jsonutil.CanonicalValue   `json:"runtimeConfiguration,omitempty"`
	ProviderInputs        []jsonutil.CanonicalValue `json:"providerInputs,omitempty"`
	CurrentProviderInputs []jsonutil.CanonicalValue `json:"currentProviderInputs,omitempty"`
	ProviderToolChoices   []jsonutil.CanonicalValue `json:"providerToolChoices,omitempty"`
	ProviderToolProposals []ToolCallProposal        `json:"providerToolProposals,omitempty"`

	Private any `json:"-"`
}

type AppRoute struct {
	ServerID    string      `json:"serverID"`
	ResourceURI string      `json:"resourceURI,omitempty"`
	Binding     ToolBinding `json:"binding"`
}

type AppInstance struct {
	ID                AppInstanceID    `json:"id"`
	SessionID         SessionID        `json:"sessionID"`
	TurnID            TurnID           `json:"turnID"`
	OriginOperationID ModelOperationID `json:"originOperationID"`
	OriginToolCallID  ToolCallID       `json:"originToolCallID"`
	ServerID          string           `json:"serverID"`
	ResourceURI       string           `json:"resourceURI,omitempty"`
	CreatedAt         time.Time        `json:"createdAt"`
	Views             []AppViewID      `json:"views,omitempty"`
	Route             *AppRoute        `json:"-"`
	UnavailableReason string           `json:"unavailableReason,omitempty"`
}
