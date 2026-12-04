package session

import (
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type DirectCapabilitySelection struct {
	ProviderIdentity string `json:"providerIdentity"`
	ProviderLocalID  string `json:"providerLocalID"`
	Name             string `json:"name"`
	Type             string `json:"type"`
}

func (s DirectCapabilitySelection) CanonicalKey() string {
	return "direct:" +
		s.ProviderIdentity + ":" +
		s.ProviderLocalID + ":" +
		s.Type + ":" +
		s.Name
}

type CapabilitySelection struct {
	Artifact *ArtifactSelection         `json:"artifact,omitempty"`
	Direct   *DirectCapabilitySelection `json:"direct,omitempty"`
}

func (s CapabilitySelection) CanonicalKey() string {
	switch {
	case s.Artifact != nil:
		return s.Artifact.CanonicalKey()
	case s.Direct != nil:
		return s.Direct.CanonicalKey()
	default:
		return ""
	}
}

type ToolSelectionIntent struct {
	Key           string                  `json:"key,omitempty"`
	Capability    CapabilitySelection     `json:"capability"`
	AutoExecute   *bool                   `json:"autoExecute,omitempty"`
	UserArguments jsonutil.CanonicalValue `json:"userArguments,omitempty"`
}

func (s ToolSelectionIntent) CanonicalKey() string {
	if strings.TrimSpace(s.Key) != "" {
		return s.Key
	}
	return s.Capability.CanonicalKey()
}

type ToolOverride struct {
	Key   string                             `json:"key"`
	Mode  basesession.CollectionOverrideMode `json:"mode"`
	Value *ToolSelectionIntent               `json:"value,omitempty"`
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

	History  basesession.HistorySelection `json:"history,omitzero"`
	Metadata jsonutil.CanonicalValue      `json:"metadata,omitempty"`
}
