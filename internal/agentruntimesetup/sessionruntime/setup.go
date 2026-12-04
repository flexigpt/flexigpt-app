package sessionruntime

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	inferenceRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/inference"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/invocation"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/attachmentruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
)

const (
	typeStr = "type"

	resolutionItemKindTool        = "tool"
	resolutionItemKindSkill       = "skill"
	resolutionItemKindInstruction = "instruction"
	resolutionItemKindMCP         = "mcp"

	toolChoicePrefix = resolutionItemKindTool

	jsonSchemaTypeObject = "object"

	skillToolLoadName         = "skills-load"
	skillToolUnloadName       = "skills-unload"
	skillToolReadResourceName = "skills-readresource"
	skillToolRunScriptName    = "skills-runscript"
)

// ArtifactSnapshotReader is the narrow generic Artifact read capability used
// by runtime setup to enforce explicit Session selection pins. Session and
// inference do not receive this dependency.
type ArtifactSnapshotReader interface {
	GetMany(
		ctx context.Context,
		refs []artifactModel.ArtifactRef,
	) ([]artifactModel.Artifact, error)
}

type Dependencies struct {
	BaseCheckpoints basesession.CheckpointSink
	BaseRecovery    basesession.RecoverySource
	Events          sessionRuntime.EventPublisher
	AttachmentStore attachmentRuntime.SnapshotStore

	Providers         *inferenceRuntime.ProviderSetAPI
	Models            *modelruntime.SourceResolver
	ArtifactSnapshots ArtifactSnapshotReader

	Agents     *agentAPI.Service
	Workspaces *workspaceAPI.Service
	Texts      *textAPI.Service
	Tools      *toolAPI.Service

	ToolCaller toolruntime.GoToolCaller

	SkillResolver *skillruntime.Resolver
	SkillRuntime  *skillRuntime.Service

	MCPRuntime *mcpConnection.MCPRuntimeManager
	MCPBridge  *invocation.ToolBridge
}

func New(
	ctx context.Context,
	dependencies Dependencies,
) (*sessionRuntime.Runtime, error) {
	if err := dependencies.validate(); err != nil {
		return nil, err
	}

	attachmentService, err := attachmentRuntime.NewRuntime(
		dependencies.AttachmentStore,
	)
	if err != nil {
		return nil, err
	}
	attachments := attachmentruntime.NewReferenceMaterializer(attachmentService)
	coordinator := newCoordinator(dependencies, attachments)

	goExecutor, err := toolruntime.NewGoToolExecutor(
		dependencies.Tools,
		dependencies.ToolCaller,
	)
	if err != nil {
		return nil, err
	}

	mcpExecutor, err := mcpruntime.NewSessionToolExecutor(
		dependencies.MCPBridge,
	)
	if err != nil {
		return nil, err
	}

	skillExecutor, err := skillruntime.NewSessionToolExecutor(
		dependencies.SkillResolver,
		dependencies.SkillRuntime,
	)
	if err != nil {
		return nil, err
	}

	router, err := toolruntime.NewRouter(
		map[basesession.ToolBindingKind]basesession.ToolExecutor{
			basesession.ToolBindingKindGo:    goExecutor,
			basesession.ToolBindingKindMCP:   mcpExecutor,
			basesession.ToolBindingKindSkill: skillExecutor,
		},
	)
	if err != nil {
		return nil, err
	}

	baseDependencies := basesession.RuntimeDependencies{
		Preparation:       coordinator,
		Operations:        coordinator,
		Templates:         coordinator,
		InstructionSkills: coordinator,
		Model:             coordinator,
		Tools:             router,
		Skills:            skillExecutor,
		Apps:              coordinator,
		Attachments:       attachments,
		Diagnostics:       runtimeDiagnosticLogger{},
		Checkpoints:       dependencies.BaseCheckpoints,
		Recovery:          dependencies.BaseRecovery,
	}
	if dependencies.Events != nil {
		baseDependencies.Events = sessionRuntime.AdaptEventPublisher(
			dependencies.Events,
		)
	}

	runtimeValue, err := sessionRuntime.NewRuntime(baseDependencies)
	if err != nil {
		return nil, err
	}

	if err := runtimeValue.Restore(ctx); err != nil {
		runtimeValue.Close()
		return nil, fmt.Errorf("restore Session runtime: %w", err)
	}

	return runtimeValue, nil
}

func (d Dependencies) validate() error {
	switch {
	case d.BaseCheckpoints == nil:
		return errors.New(
			"runtime setup requires a BaseSession checkpoint sink",
		)
	case d.BaseRecovery == nil:
		return errors.New(
			"runtime setup requires a BaseSession recovery source",
		)
	case d.AttachmentStore == nil:
		return errors.New(
			"runtime setup requires attachment snapshot storage",
		)
	case d.Providers == nil:
		return errors.New(
			"runtime setup requires an inference provider runtime",
		)
	case d.Models == nil:
		return errors.New("runtime setup requires a Model runtime")
	case d.ArtifactSnapshots == nil:
		return errors.New("runtime setup requires an Artifact snapshot reader")
	case d.Agents == nil:
		return errors.New("runtime setup requires an Agent service")
	case d.Workspaces == nil:
		return errors.New("runtime setup requires a Workspace service")
	case d.Texts == nil:
		return errors.New("runtime setup requires a Text service")
	case d.Tools == nil:
		return errors.New("runtime setup requires a Tool service")
	case d.ToolCaller == nil:
		return errors.New("runtime setup requires a Go Tool caller")
	case d.SkillResolver == nil:
		return errors.New(
			"runtime setup requires an Artifact Skill resolver",
		)
	case d.SkillRuntime == nil:
		return errors.New("runtime setup requires a Skill runtime")
	case d.MCPRuntime == nil:
		return errors.New("runtime setup requires an MCP runtime")
	case d.MCPBridge == nil:
		return errors.New(
			"runtime setup requires an MCP invocation bridge",
		)
	default:
		return nil
	}
}

type runtimeDiagnosticLogger struct{}

func (runtimeDiagnosticLogger) ReportRuntimeDiagnostic(
	_ context.Context,
	diagnostic basesession.RuntimeDiagnostic,
) {
	slog.Warn(
		"session runtime diagnostic",
		"sessionID", diagnostic.SessionID,
		"turnID", diagnostic.TurnID,
		"operation", diagnostic.Operation,
		"message", diagnostic.Message,
		"cause", diagnostic.Cause,
	)
}
