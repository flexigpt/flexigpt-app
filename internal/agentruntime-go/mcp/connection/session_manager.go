package connection

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/mcppolicy"
)

const (
	runtimeSnapshotTTL               = time.Hour
	defaultMCPConnectTimeout         = 30 * time.Second
	defaultInteractiveMCPAuthTimeout = 10 * time.Minute
	defaultMCPRefreshTimeout         = time.Minute
)

const (
	artifactDiscoveryPageKindTools             = "tools"
	artifactDiscoveryPageKindResources         = "resources"
	artifactDiscoveryPageKindResourceTemplates = "resourceTemplates"
	artifactDiscoveryPageKindPrompts           = "prompts"
)

type discoverySnapshotDigestPayload struct {
	Server                    mcpServer.ServerID                      `json:"server"`
	NegotiatedProtocolVersion string                                  `json:"negotiatedProtocolVersion,omitempty"`
	ServerInfo                *mcpServer.MCPImplementationInfo        `json:"serverInfo,omitempty"`
	ServerCapabilities        *mcpServer.MCPServerCapabilitiesSummary `json:"serverCapabilities,omitempty"`
	Instructions              string                                  `json:"instructions,omitempty"`
	Tools                     []mcpServer.MCPToolCapability           `json:"tools,omitempty"`
	Resources                 []mcpServer.MCPResourceRef              `json:"resources,omitempty"`
	ResourceTemplates         []mcpServer.MCPResourceTemplateRef      `json:"resourceTemplates,omitempty"`
	Prompts                   []mcpServer.MCPPromptRef                `json:"prompts,omitempty"`
}

type ClientSession interface {
	Close(ctx context.Context) error

	Discover(
		ctx context.Context,
		config mcpServer.RuntimeConfig,
	) (mcpServer.MCPDiscoverySnapshot, error)

	CallTool(
		ctx context.Context,
		toolName string,
		arguments map[string]any,
	) (*mcpServer.InvokeMCPToolResponseBody, error)

	ReadResource(
		ctx context.Context,
		uri string,
	) (*mcpServer.MCPReadResourceResponseBody, error)

	GetPrompt(
		ctx context.Context,
		name string,
		arguments map[string]string,
	) (*mcpServer.MCPGetPromptResponseBody, error)

	Complete(
		ctx context.Context,
		request mcpServer.MCPCompleteArgumentRequestBody,
	) (*mcpServer.MCPCompletionResult, error)
}

type ClientFactory interface {
	Connect(
		ctx context.Context,
		config mcpServer.RuntimeConfig,
		authorization PreparedConnection,
		notifications mcpServer.ClientNotificationSink,
	) (ClientSession, error)
}

type sessionState struct {
	server     mcpServer.ServerID
	catalog    mcpServer.CatalogID
	version    mcpServer.Digest
	generation uint64
	config     mcpServer.RuntimeConfig

	status mcpServer.MCPServerStatus
	client ClientSession

	snapshot          mcpServer.MCPDiscoverySnapshot
	lastError         string
	lastConnectedAt   time.Time
	lastSyncedAt      time.Time
	snapshotExpiresAt time.Time
}

type connectionAttempt struct {
	generation uint64
	cancel     context.CancelFunc
}

type SessionLifecycleCleaner interface {
	ClearServer(server mcpServer.ServerID)
	Clear()
}

type MCPRuntimeManager struct {
	source     mcpServer.ServerSource
	authorizer ConnectionAuthorizer
	factory    ClientFactory

	lifecycleContext context.Context
	cancelLifecycle  context.CancelFunc

	mu          sync.RWMutex
	cleaner     SessionLifecycleCleaner
	sessions    map[mcpServer.ServerID]*sessionState
	generations map[mcpServer.ServerID]uint64
	timers      map[mcpServer.ServerID]*time.Timer
	attempts    map[mcpServer.ServerID]connectionAttempt
	closed      bool
}

func NewMCPRuntimeManager(
	source mcpServer.ServerSource,
	authorizer ConnectionAuthorizer,
	factory ClientFactory,
) (*MCPRuntimeManager, error) {
	if source == nil ||
		authorizer == nil ||
		factory == nil {
		return nil, fmt.Errorf(
			"%w: MCP runtime dependencies are incomplete",
			mcpServer.ErrInvalid,
		)
	}

	lifecycleContext, cancelLifecycle := context.WithCancel(context.Background())

	return &MCPRuntimeManager{
		source:           source,
		authorizer:       authorizer,
		factory:          factory,
		lifecycleContext: lifecycleContext,
		cancelLifecycle:  cancelLifecycle,
		sessions:         make(map[mcpServer.ServerID]*sessionState),
		generations:      make(map[mcpServer.ServerID]uint64),
		timers:           make(map[mcpServer.ServerID]*time.Timer),
		attempts:         make(map[mcpServer.ServerID]connectionAttempt),
	}, nil
}

// Connect resolves and verifies the full Artifact-backed server state once,
// materializes the runtime configuration, establishes the client session, and
// captures the session version.
//
// Tool calls do not repeat Source snapshot verification. Mutations explicitly
// invalidate sessions, while explicit Refresh performs a new full resolution.
func (m *MCPRuntimeManager) Connect(
	ctx context.Context,
	ref mcpServer.ServerID,
) (*mcpServer.MCPServerRuntimeSnapshot, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}

	attemptContext, generation, previous, timer, err := m.beginConnection(
		ctx,
		ref,
	)
	if err != nil {
		return nil, err
	}
	defer m.finishConnectionAttempt(ref, generation)

	return m.connect(
		attemptContext,
		ref,
		generation,
		previous,
		timer,
	)
}

// StartConnect starts one managed connection attempt and immediately returns
// the Connecting snapshot. OAuth browser interaction and discovery continue in
// the runtime-owned context and can be cancelled by Disconnect or Invalidate.
func (m *MCPRuntimeManager) StartConnect(
	ctx context.Context,
	ref mcpServer.ServerID,
) (*mcpServer.MCPServerRuntimeSnapshot, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}

	attemptContext, generation, previous, timer, err := m.beginConnection(
		m.lifecycleContext,
		ref,
	)
	if err != nil {
		return nil, err
	}

	backgroundutil.Launch(
		nil,
		"MCP connection",
		func() {
			defer m.finishConnectionAttempt(ref, generation)

			if _, connectErr := m.connect(
				attemptContext,
				ref,
				generation,
				previous,
				timer,
			); connectErr != nil && !errors.Is(connectErr, context.Canceled) {
				slog.Debug("background MCP connection finished with an error", "server", ref, "error", connectErr)
			}
		},
		func(failure backgroundutil.PanicFailureError) {
			m.setErrorIfCurrent(ref, generation, failure)
		},
	)

	return m.Status(ctx, ref)
}

func (m *MCPRuntimeManager) Disconnect(
	ctx context.Context,
	ref mcpServer.ServerID,
) error {
	if err := ref.Validate(); err != nil {
		return err
	}
	state, timer, cancelAttempt := m.disconnectSession(ref)

	if cancelAttempt != nil {
		cancelAttempt()
	}
	if timer != nil {
		timer.Stop()
	}
	if state == nil || state.client == nil {
		return nil
	}
	return closeMCPClient(ctx, state.client)
}

func (m *MCPRuntimeManager) InvalidateCatalog(
	ctx context.Context,
	ref mcpServer.CatalogID,
) error {
	if err := ref.Validate(); err != nil {
		return err
	}

	m.mu.RLock()
	refs := make([]mcpServer.ServerID, 0)
	for serverRef, state := range m.sessions {
		if state.catalog == ref {
			refs = append(refs, serverRef)
		}
	}
	m.mu.RUnlock()

	slices.Sort(refs)

	var output error
	for _, serverRef := range refs {
		output = errors.Join(output, m.Invalidate(ctx, serverRef))
	}
	return output
}

func (m *MCPRuntimeManager) ListTools(
	ctx context.Context,
	ref mcpServer.ServerID,
) ([]mcpServer.MCPToolCapability, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return nil, err
	}
	output := append([]mcpServer.MCPToolCapability{}, snapshot.Tools...)
	sort.Slice(output, func(left, right int) bool {
		return output[left].ToolName < output[right].ToolName
	})
	return output, nil
}

func (m *MCPRuntimeManager) ListToolsPage(
	ctx context.Context,
	ref mcpServer.ServerID,
	pageSize int,
	pageToken string,
) (mcpServer.MCPToolCapabilityPage, error) {
	if err := ref.Validate(); err != nil {
		return mcpServer.MCPToolCapabilityPage{}, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return mcpServer.MCPToolCapabilityPage{}, err
	}
	values := make([]mcpServer.MCPToolCapability, len(snapshot.Tools))
	for index, value := range snapshot.Tools {
		values[index] = cloneTool(value)
	}
	sort.Slice(values, func(left, right int) bool {
		return values[left].ToolName < values[right].ToolName
	})
	items, next, err := paginateArtifactDiscoveryItems(
		ref,
		snapshot.Digest,
		artifactDiscoveryPageKindTools,
		values,
		pageSize,
		pageToken,
	)
	if err != nil {
		return mcpServer.MCPToolCapabilityPage{}, err
	}
	return mcpServer.MCPToolCapabilityPage{
		Items:         items,
		NextPageToken: optionalMCPPageToken(next),
	}, nil
}

func (m *MCPRuntimeManager) ListResources(
	ctx context.Context,
	ref mcpServer.ServerID,
) ([]mcpServer.MCPResourceRef, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return nil, err
	}
	output := append([]mcpServer.MCPResourceRef{}, snapshot.Resources...)
	sort.Slice(output, func(left, right int) bool {
		return output[left].URI < output[right].URI
	})
	return output, nil
}

func (m *MCPRuntimeManager) ListResourcesPage(
	ctx context.Context,
	ref mcpServer.ServerID,
	pageSize int,
	pageToken string,
) (mcpServer.MCPResourcePage, error) {
	if err := ref.Validate(); err != nil {
		return mcpServer.MCPResourcePage{}, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return mcpServer.MCPResourcePage{}, err
	}
	values := append([]mcpServer.MCPResourceRef(nil), snapshot.Resources...)
	sort.Slice(values, func(left, right int) bool {
		return values[left].URI < values[right].URI
	})
	items, next, err := paginateArtifactDiscoveryItems(
		ref, snapshot.Digest, artifactDiscoveryPageKindResources,
		values, pageSize, pageToken,
	)
	if err != nil {
		return mcpServer.MCPResourcePage{}, err
	}
	return mcpServer.MCPResourcePage{
		Items:         items,
		NextPageToken: optionalMCPPageToken(next),
	}, nil
}

func (m *MCPRuntimeManager) ListResourceTemplates(
	ctx context.Context,
	ref mcpServer.ServerID,
) ([]mcpServer.MCPResourceTemplateRef, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return nil, err
	}
	output := append(
		[]mcpServer.MCPResourceTemplateRef{},
		snapshot.ResourceTemplates...,
	)
	sort.Slice(output, func(left, right int) bool {
		return output[left].URITemplate < output[right].URITemplate
	})
	return output, nil
}

func (m *MCPRuntimeManager) ListResourceTemplatesPage(
	ctx context.Context,
	ref mcpServer.ServerID,
	pageSize int,
	pageToken string,
) (mcpServer.MCPResourceTemplatePage, error) {
	if err := ref.Validate(); err != nil {
		return mcpServer.MCPResourceTemplatePage{}, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return mcpServer.MCPResourceTemplatePage{}, err
	}
	values := append(
		[]mcpServer.MCPResourceTemplateRef(nil),
		snapshot.ResourceTemplates...,
	)
	sort.Slice(values, func(left, right int) bool {
		return values[left].URITemplate < values[right].URITemplate
	})
	items, next, err := paginateArtifactDiscoveryItems(
		ref, snapshot.Digest, artifactDiscoveryPageKindResourceTemplates,
		values, pageSize, pageToken,
	)
	if err != nil {
		return mcpServer.MCPResourceTemplatePage{}, err
	}
	return mcpServer.MCPResourceTemplatePage{
		Items:         items,
		NextPageToken: optionalMCPPageToken(next),
	}, nil
}

func (m *MCPRuntimeManager) ListPrompts(
	ctx context.Context,
	ref mcpServer.ServerID,
) ([]mcpServer.MCPPromptRef, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return nil, err
	}
	output := append([]mcpServer.MCPPromptRef{}, snapshot.Prompts...)
	sort.Slice(output, func(left, right int) bool {
		return output[left].PromptName < output[right].PromptName
	})
	return output, nil
}

func (m *MCPRuntimeManager) ListPromptsPage(
	ctx context.Context,
	ref mcpServer.ServerID,
	pageSize int,
	pageToken string,
) (mcpServer.MCPPromptPage, error) {
	if err := ref.Validate(); err != nil {
		return mcpServer.MCPPromptPage{}, err
	}
	snapshot, err := m.currentSnapshot(ref)
	if err != nil {
		return mcpServer.MCPPromptPage{}, err
	}
	values := append([]mcpServer.MCPPromptRef(nil), snapshot.Prompts...)
	sort.Slice(values, func(left, right int) bool {
		return values[left].PromptName < values[right].PromptName
	})
	items, next, err := paginateArtifactDiscoveryItems(
		ref, snapshot.Digest, artifactDiscoveryPageKindPrompts,
		values, pageSize, pageToken,
	)
	if err != nil {
		return mcpServer.MCPPromptPage{}, err
	}
	return mcpServer.MCPPromptPage{
		Items:         items,
		NextPageToken: optionalMCPPageToken(next),
	}, nil
}

func (m *MCPRuntimeManager) ReadResource(
	ctx context.Context,
	ref mcpServer.ServerID,
	uri string,
) (*mcpServer.MCPReadResourceResponseBody, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}
	if uri == "" {
		return nil, fmt.Errorf(
			"%w: MCP resource URI is required",
			mcpServer.ErrMCPInvalidRuntimeRequest,
		)
	}

	state, err := m.readySession(ref)
	if err != nil {
		return nil, err
	}
	body, err := state.client.ReadResource(ctx, uri)
	if err != nil {
		return nil, redactRuntimeError(
			err,
			state.config.SensitiveValues,
		)
	}
	if body == nil {
		return nil, fmt.Errorf(
			"%w: MCP resource read returned no response",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}
	return body, nil
}

func (m *MCPRuntimeManager) GetPrompt(
	ctx context.Context,
	ref mcpServer.ServerID,
	name string,
	arguments map[string]string,
) (*mcpServer.MCPGetPromptResponseBody, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}
	if name == "" {
		return nil, fmt.Errorf(
			"%w: MCP prompt name is required",
			mcpServer.ErrMCPInvalidRuntimeRequest,
		)
	}

	state, err := m.readySession(ref)
	if err != nil {
		return nil, err
	}
	body, err := state.client.GetPrompt(
		ctx,
		name,
		arguments,
	)
	if err != nil {
		return nil, redactRuntimeError(
			err,
			state.config.SensitiveValues,
		)
	}
	if body == nil {
		return nil, fmt.Errorf(
			"%w: MCP prompt read returned no response",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}
	return body, nil
}

func (m *MCPRuntimeManager) Complete(
	ctx context.Context,
	ref mcpServer.ServerID,
	request mcpServer.MCPCompleteArgumentRequestBody,
) (*mcpServer.MCPCompletionResult, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}

	state, err := m.readySession(ref)
	if err != nil {
		return nil, err
	}
	body, err := state.client.Complete(ctx, request)
	if err != nil {
		return nil, redactRuntimeError(
			err,
			state.config.SensitiveValues,
		)
	}
	if body == nil {
		return nil, fmt.Errorf(
			"%w: MCP completion returned no response",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}
	return body, nil
}

func (m *MCPRuntimeManager) CallToolDryRun(
	ctx context.Context,
	ref mcpServer.ServerID,
	request mcpServer.InvokeMCPToolRequestBody,
) (mcpServer.RuntimeConfig, mcpServer.MCPToolCapability, error) {
	if err := ref.Validate(); err != nil {
		return mcpServer.RuntimeConfig{}, mcpServer.MCPToolCapability{}, err
	}
	if request.ToolName == "" {
		return mcpServer.RuntimeConfig{},
			mcpServer.MCPToolCapability{},
			fmt.Errorf("%w: MCP tool name is required", mcpServer.ErrMCPInvalidRuntimeRequest)
	}

	state, err := m.readySession(ref)
	if err != nil {
		return mcpServer.RuntimeConfig{}, mcpServer.MCPToolCapability{}, err
	}

	tool, err := toolByName(state.snapshot, request.ToolName)
	if err != nil {
		return mcpServer.RuntimeConfig{}, mcpServer.MCPToolCapability{}, err
	}
	if request.ToolDigest != "" &&
		request.ToolDigest != tool.Digest {
		override := state.config.Policy.ToolPolicies[tool.ToolName]
		if !override.AllowStaleDigest {
			return mcpServer.RuntimeConfig{},
				mcpServer.MCPToolCapability{},
				fmt.Errorf(
					"%w: MCP tool digest changed",
					mcpServer.ErrMCPStaleReference,
				)
		}
	}

	config := cloneRuntimeConfig(state.config)
	config.InvocationGeneration = state.generation
	config.InvocationSnapshotDigest = state.snapshot.Digest
	return config, cloneTool(tool), nil
}

// AppPolicy returns the policy captured for a runtime server session. It is
// intentionally limited to policy state; callers do not receive secrets,
// transport clients, or mutable runtime configuration.
//
// A disconnected retained session may still serve an existing App view, so
// this does not require Ready state. Invalidation removes the session and
// therefore prevents stale App routes from using an obsolete policy.
func (m *MCPRuntimeManager) AppPolicy(
	_ context.Context,
	ref mcpServer.ServerID,
) (mcppolicy.MCPAppsPolicy, error) {
	if err := ref.Validate(); err != nil {
		return mcppolicy.MCPAppsPolicy{}, err
	}

	m.mu.RLock()
	defer m.mu.RUnlock()

	state := m.sessions[ref]
	if m.closed || state == nil || state.config.Server != ref {
		return mcppolicy.MCPAppsPolicy{}, fmt.Errorf(
			"%w: MCP server policy is unavailable",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}

	return mcppolicy.Clone(state.config.Policy).AppsPolicy, nil
}

func (m *MCPRuntimeManager) CallTool(
	ctx context.Context,
	ref mcpServer.ServerID,
	request mcpServer.InvokeMCPToolRequestBody,
) (*mcpServer.InvokeMCPToolResponseBody, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}

	state, err := m.readySession(ref)
	if err != nil {
		return nil, err
	}
	if request.ExpectedGeneration != 0 &&
		request.ExpectedGeneration != state.generation {
		return nil, fmt.Errorf(
			"%w: MCP runtime generation changed after authorization",
			mcpServer.ErrMCPStaleReference,
		)
	}
	if request.ExpectedSnapshotDigest != "" &&
		request.ExpectedSnapshotDigest != state.snapshot.Digest {
		return nil, fmt.Errorf(
			"%w: MCP discovery snapshot changed after authorization",
			mcpServer.ErrMCPStaleReference,
		)
	}
	tool, err := toolByName(state.snapshot, request.ToolName)
	if err != nil {
		return nil, err
	}
	if !tool.Enabled || tool.TaskSupport == mcpServer.MCPTaskSupportRequired {
		return nil, fmt.Errorf(
			"%w: MCP tool %q is disabled or unsupported",
			mcpServer.ErrMCPPolicyDenied,
			tool.ToolName,
		)
	}
	if request.ToolDigest != "" && request.ToolDigest != tool.Digest {
		override := state.config.Policy.ToolPolicies[tool.ToolName]
		if !override.AllowStaleDigest {
			return nil, fmt.Errorf(
				"%w: MCP tool digest changed",
				mcpServer.ErrMCPStaleReference,
			)
		}
	}

	body, err := state.client.CallTool(
		ctx,
		request.ToolName,
		request.Arguments,
	)
	if err != nil {
		return nil, redactRuntimeError(
			err,
			state.config.SensitiveValues,
		)
	}
	if body == nil {
		return nil, fmt.Errorf(
			"%w: MCP tool call returned no response",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}

	body.Server = ref
	body.ToolName = request.ToolName
	body.ProviderToolName = request.ProviderToolName
	body.Provenance.Server = ref
	body.Provenance.Catalog = state.catalog
	body.Provenance.ServerDisplayName = state.config.DisplayName
	body.Provenance.ToolName = request.ToolName
	body.Provenance.ProviderToolName = request.ProviderToolName
	body.Provenance.ToolDigest = tool.Digest
	body.Provenance.ToolUseID = request.ToolUseID
	body.Provenance.ChoiceID = request.ChoiceID
	body.Provenance.ApprovalID = request.ApprovalID
	body.Provenance.AppInstanceID = request.AppInstanceID

	appsPolicy := state.config.Policy.AppsPolicy
	if appsPolicy.Enabled &&
		tool.App != nil &&
		tool.App.ResourceURI != "" {
		body.Provenance.AppResourceURI = tool.App.ResourceURI
		if body.App == nil {
			body.App = &mcpServer.MCPToolAppRenderInfo{
				ResourceURI: tool.App.ResourceURI,
			}
		} else if body.App.ResourceURI == "" {
			body.App.ResourceURI = tool.App.ResourceURI
		}
		body.App.AllowAppInitiatedToolCalls = appsPolicy.AllowAppInitiatedToolCalls
		body.App.RequireApprovalForOpenLink = appsPolicy.RequireApprovalForOpenLink
		body.App.RequireApprovalForContextUpdates = appsPolicy.RequireApprovalForContextUpdates
	}
	return body, nil
}

func (m *MCPRuntimeManager) OnClientNotification(
	ctx context.Context,
	event mcpServer.ClientNotification,
) {
	if m == nil || event.Server == "" {
		return
	}

	switch event.Kind {
	case mcpServer.ClientNotificationToolListChanged,
		mcpServer.ClientNotificationResourceListChanged,
		mcpServer.ClientNotificationPromptListChanged:
		m.scheduleRefresh(ctx, event.Server)
	case mcpServer.ClientNotificationResourceUpdated:
		slog.Debug(
			"MCP resource update notification received",
			"server", event.Server,
			"uri", event.ResourceURI,
		)

	case mcpServer.ClientNotificationProgress:
		slog.Debug(
			"MCP progress notification received",
			"server", event.Server,
			"progress", event.Progress,
			"total", event.Total,
			"message", event.Message,
		)
	default:
	}
}

func (m *MCPRuntimeManager) Close(ctx context.Context) error {
	if m == nil {
		return nil
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return nil
	}
	m.closed = true

	cancelLifecycle := m.cancelLifecycle
	m.cancelLifecycle = nil
	cleaner := m.cleaner
	m.cleaner = nil
	states := make([]*sessionState, 0, len(m.sessions))
	for ref, state := range m.sessions {
		m.generations[ref]++
		states = append(states, state)
	}
	timers := make([]*time.Timer, 0, len(m.timers))
	for _, timer := range m.timers {
		timers = append(timers, timer)
	}
	attemptCancels := make([]context.CancelFunc, 0, len(m.attempts))
	for _, attempt := range m.attempts {
		if attempt.cancel != nil {
			attemptCancels = append(attemptCancels, attempt.cancel)
		}
	}
	m.sessions = make(map[mcpServer.ServerID]*sessionState)
	m.timers = make(map[mcpServer.ServerID]*time.Timer)
	m.attempts = make(map[mcpServer.ServerID]connectionAttempt)
	m.mu.Unlock()

	if cleaner != nil {
		cleaner.Clear()
	}
	if cancelLifecycle != nil {
		cancelLifecycle()
	}
	for _, cancelAttempt := range attemptCancels {
		cancelAttempt()
	}
	for _, timer := range timers {
		timer.Stop()
	}

	var output error
	for _, state := range states {
		if state.client == nil {
			continue
		}
		output = errors.Join(output, closeMCPClient(ctx, state.client))
	}
	return output
}

func (m *MCPRuntimeManager) Refresh(
	ctx context.Context,
	ref mcpServer.ServerID,
) (*mcpServer.MCPServerRuntimeSnapshot, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}

	state, found := m.session(ref)
	if !found || state.client == nil {
		return nil, fmt.Errorf(
			"%w: MCP server is not connected",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}

	refreshCtx, cancel := withMCPRefreshTimeout(ctx)
	defer cancel()

	// Refresh verifies source/version but does not create a new connection.
	// Preparing authentication here creates an unused handler and can reset
	// the authorization status of an already connected server.
	resolved, err := m.source.ResolveServer(refreshCtx, ref)
	if err != nil {
		m.setErrorIfCurrent(ref, state.generation, err)
		return nil, err
	}
	if err := resolved.Validate(); err != nil {
		m.setErrorIfCurrent(ref, state.generation, err)
		return nil, err
	}
	config := cloneRuntimeConfig(resolved.Config)
	if resolved.Version != state.version {
		_ = m.Invalidate(context.WithoutCancel(ctx), ref)
		return nil, fmt.Errorf(
			"%w: MCP server version changed; reconnect is required",
			mcpServer.ErrMCPStaleReference,
		)
	}

	snapshot, err := state.client.Discover(refreshCtx, config)
	if err != nil {
		err = redactRuntimeError(err, config.SensitiveValues)
		m.setErrorIfCurrent(ref, state.generation, err)
		return nil, err
	}

	now := time.Now().UTC()
	normalizeSnapshot(&snapshot, ref, now)

	m.mu.Lock()
	current := m.sessions[ref]
	if current == nil ||
		m.generations[ref] != state.generation ||
		current.generation != state.generation ||
		current.client != state.client ||
		current.version != resolved.Version {
		m.mu.Unlock()
		return nil, fmt.Errorf(
			"%w: MCP session changed during refresh",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}
	current.config = cloneRuntimeConfig(config)
	current.snapshot = cloneSnapshot(snapshot)
	current.status = mcpServer.MCPServerStatusReady
	current.lastError = ""
	current.lastSyncedAt = now
	current.snapshotExpiresAt = now.Add(runtimeSnapshotTTL)
	m.mu.Unlock()

	return m.Status(ctx, ref)
}

// Invalidate removes the derived runtime session after an MCP lifecycle,
// policy, installation-overlay, or secret-binding mutation.
//
// It deliberately does not resolve the server again. The mutation path has
// already established that the prior runtime version is obsolete.
func (m *MCPRuntimeManager) Invalidate(
	ctx context.Context,
	ref mcpServer.ServerID,
) error {
	if err := ref.Validate(); err != nil {
		return err
	}

	state, timer, cancelAttempt := m.removeSession(ref)
	if cancelAttempt != nil {
		cancelAttempt()
	}
	if timer != nil {
		timer.Stop()
	}
	if state == nil || state.client == nil {
		return nil
	}

	closeCtx, cancel := context.WithTimeout(
		context.WithoutCancel(ctx),
		5*time.Second,
	)
	defer cancel()
	return state.client.Close(closeCtx)
}

func (m *MCPRuntimeManager) Status(
	ctx context.Context,
	ref mcpServer.ServerID,
) (*mcpServer.MCPServerRuntimeSnapshot, error) {
	if err := ref.Validate(); err != nil {
		return nil, err
	}

	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.closed {
		return nil, mcpServer.ErrClosed
	}
	state := m.sessions[ref]
	if state == nil {
		return &mcpServer.MCPServerRuntimeSnapshot{
			Server:     ref,
			Status:     mcpServer.MCPServerStatusDisconnected,
			Generation: m.generations[ref],
		}, nil
	}

	return runtimeSnapshot(state), nil
}

func (m *MCPRuntimeManager) SetSessionLifecycleCleaner(
	cleaner SessionLifecycleCleaner,
) {
	if m == nil {
		return
	}

	m.mu.Lock()
	previous := m.cleaner
	m.cleaner = cleaner
	closed := m.closed
	m.mu.Unlock()

	if previous != nil && previous != cleaner {
		previous.Clear()
	}
	if closed && cleaner != nil {
		cleaner.Clear()
	}
}

func (m *MCPRuntimeManager) connect(
	ctx context.Context,
	ref mcpServer.ServerID,
	generation uint64,
	previous *sessionState,
	timer *time.Timer,
) (*mcpServer.MCPServerRuntimeSnapshot, error) {
	if timer != nil {
		timer.Stop()
	}
	if previous != nil && previous.client != nil {
		_ = closeMCPClient(ctx, previous.client)
	}

	resolved, config, authConn, err := m.resolveForConnection(ctx, ref)
	if err != nil {
		m.setErrorIfCurrent(ref, generation, err)
		return nil, err
	}
	m.setConnectingCatalogIfCurrent(ref, generation, resolved.Catalog)
	if !m.connectionCurrent(ref, generation) {
		return nil, fmt.Errorf(
			"%w: MCP connection was superseded",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}

	connectCtx, cancel := withMCPConnectTimeout(ctx, config)
	defer cancel()

	client, err := m.factory.Connect(connectCtx, config, authConn, m)
	if err == nil && client == nil {
		err = fmt.Errorf(
			"%w: MCP client factory returned no session",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}
	if err != nil {
		err = redactRuntimeError(
			err,
			config.SensitiveValues,
			authConn.SensitiveValues,
		)
		if m.setErrorIfCurrent(ref, generation, err) {
			m.authorizer.ConnectionFailed(context.WithoutCancel(ctx), config, err)
		}
		return nil, err
	}

	clientOwned := true
	defer func() {
		if clientOwned {
			_ = closeMCPClient(ctx, client)
		}
	}()

	snapshot, err := client.Discover(connectCtx, config)
	if err != nil {
		clientOwned = false
		closeErr := closeMCPClient(ctx, client)
		err = redactRuntimeError(
			errors.Join(err, closeErr),
			config.SensitiveValues,
			authConn.SensitiveValues,
		)
		if m.setErrorIfCurrent(ref, generation, err) {
			m.authorizer.ConnectionFailed(context.WithoutCancel(ctx), config, err)
		}
		return nil, err
	}

	now := time.Now().UTC()
	normalizeSnapshot(&snapshot, ref, now)
	if !m.commitConnection(
		ref,
		generation,
		resolved,
		config,
		client,
		snapshot,
		now,
	) {
		clientOwned = false
		_ = closeMCPClient(ctx, client)
		return nil, fmt.Errorf(
			"%w: MCP connection was superseded",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}

	clientOwned = false
	m.authorizer.ConnectionSucceeded(
		context.WithoutCancel(ctx),
		config,
	)
	return m.Status(ctx, ref)
}

func (m *MCPRuntimeManager) resolveForConnection(
	ctx context.Context,
	ref mcpServer.ServerID,
) (mcpServer.ResolvedServer, mcpServer.RuntimeConfig, PreparedConnection, error) {
	resolved, err := m.source.ResolveServer(ctx, ref)
	if err != nil {
		return mcpServer.ResolvedServer{},
			mcpServer.RuntimeConfig{},
			PreparedConnection{},
			err
	}
	if err := resolved.Validate(); err != nil {
		return mcpServer.ResolvedServer{},
			mcpServer.RuntimeConfig{},
			PreparedConnection{},
			err
	}
	config := cloneRuntimeConfig(resolved.Config)
	authConn, err := m.authorizer.PrepareConnection(ctx, config)
	if err != nil {
		return mcpServer.ResolvedServer{},
			mcpServer.RuntimeConfig{},
			PreparedConnection{},
			err
	}
	authConn.SensitiveValues = mergeSensitiveValues(
		config.SensitiveValues,
		authConn.SensitiveValues,
	)
	return resolved, config, authConn, nil
}

func (m *MCPRuntimeManager) currentSnapshot(
	ref mcpServer.ServerID,
) (mcpServer.MCPDiscoverySnapshot, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	state := m.sessions[ref]
	if m.closed || state == nil {
		return mcpServer.MCPDiscoverySnapshot{}, fmt.Errorf(
			"%w: MCP server is not connected",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}
	if state.status == mcpServer.MCPServerStatusReady && state.client != nil {
		return cloneSnapshot(state.snapshot), nil
	}
	if state.snapshotStillValid(time.Now().UTC()) {
		return cloneSnapshot(state.snapshot), nil
	}
	return mcpServer.MCPDiscoverySnapshot{}, fmt.Errorf(
		"%w: MCP server has no current discovery snapshot",
		mcpServer.ErrMCPRuntimeNotReady,
	)
}

func (m *MCPRuntimeManager) readySession(
	ref mcpServer.ServerID,
) (*sessionState, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	state := m.sessions[ref]
	if m.closed ||
		state == nil ||
		state.status != mcpServer.MCPServerStatusReady ||
		state.client == nil {
		return nil, fmt.Errorf(
			"%w: MCP server is not connected",
			mcpServer.ErrMCPRuntimeNotReady,
		)
	}
	// Internal read-only view. Published config and discovery payloads are
	// replaced, not edited in place. Callers clone values they return.
	value := *state
	return &value, nil
}

func (m *MCPRuntimeManager) session(
	ref mcpServer.ServerID,
) (*sessionState, bool) {
	m.mu.RLock()
	state := cloneSessionState(m.sessions[ref])
	m.mu.RUnlock()
	if state == nil {
		return nil, false
	}
	return state, true
}

func (m *MCPRuntimeManager) beginConnection(
	parent context.Context,
	ref mcpServer.ServerID,
) (context.Context, uint64, *sessionState, *time.Timer, error) {
	attemptContext, cancelAttempt := context.WithCancel(parent)
	stopLifecycle := backgroundutil.AfterContext(
		m.lifecycleContext,
		"MCP connection lifecycle cancellation",
		cancelAttempt,
		nil,
	)
	cancelConnection := func() {
		stopLifecycle()
		cancelAttempt()
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		cancelConnection()
		return nil, 0, nil, nil, mcpServer.ErrClosed
	}

	previousAttempt := m.attempts[ref]
	m.generations[ref]++
	generation := m.generations[ref]
	previous := m.sessions[ref]
	timer := m.timers[ref]

	m.attempts[ref] = connectionAttempt{
		generation: generation,
		cancel:     cancelConnection,
	}
	delete(m.timers, ref)
	next := &sessionState{
		server:     ref,
		generation: generation,
		status:     mcpServer.MCPServerStatusConnecting,
	}
	if previous != nil {
		next.catalog = previous.catalog
		if previous.snapshotStillValid(time.Now().UTC()) {
			next.snapshot = cloneSnapshot(previous.snapshot)
			next.lastSyncedAt = previous.lastSyncedAt
			next.snapshotExpiresAt = previous.snapshotExpiresAt
		}
	}
	m.sessions[ref] = next
	m.mu.Unlock()

	if previousAttempt.cancel != nil {
		previousAttempt.cancel()
	}
	m.clearApprovalSession(ref)

	return attemptContext, generation, previous, timer, nil
}

func (m *MCPRuntimeManager) finishConnectionAttempt(
	ref mcpServer.ServerID,
	generation uint64,
) {
	var cancelAttempt context.CancelFunc

	m.mu.Lock()
	attempt := m.attempts[ref]
	if attempt.generation == generation {
		cancelAttempt = attempt.cancel
		delete(m.attempts, ref)
	}
	m.mu.Unlock()

	if cancelAttempt != nil {
		cancelAttempt()
	}
}

// disconnectSession preserves a bounded process-local discovery snapshot for
// read-only capability display. Lifecycle mutation uses removeSession through
// Invalidate and therefore always drops the snapshot.
func (m *MCPRuntimeManager) disconnectSession(
	ref mcpServer.ServerID,
) (*sessionState, *time.Timer, context.CancelFunc) {
	m.mu.Lock()
	m.generations[ref]++
	state := m.sessions[ref]
	timer := m.timers[ref]
	attempt := m.attempts[ref]
	delete(m.timers, ref)
	delete(m.attempts, ref)
	if state == nil {
		m.mu.Unlock()
		m.clearApprovalSession(ref)
		return nil, timer, attempt.cancel
	}

	closed := cloneSessionState(state)
	state.client = nil
	state.generation = m.generations[ref]
	state.status = mcpServer.MCPServerStatusDisconnected
	state.lastError = ""
	if !state.snapshotStillValid(time.Now().UTC()) {
		state.snapshot = mcpServer.MCPDiscoverySnapshot{Server: ref}
		state.lastSyncedAt = time.Time{}
		state.snapshotExpiresAt = time.Time{}
	}
	m.mu.Unlock()

	m.clearApprovalSession(ref)
	return closed, timer, attempt.cancel
}

func (m *MCPRuntimeManager) setConnectingCatalogIfCurrent(
	ref mcpServer.ServerID,
	generation uint64,
	catalogRef mcpServer.CatalogID,
) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.closed || m.generations[ref] != generation {
		return
	}
	state := m.sessions[ref]
	if state == nil || state.generation != generation {
		return
	}
	state.catalog = catalogRef
}

func (m *MCPRuntimeManager) connectionCurrent(
	ref mcpServer.ServerID,
	generation uint64,
) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()

	state := m.sessions[ref]
	return !m.closed &&
		state != nil &&
		state.generation == generation &&
		m.generations[ref] == generation
}

func (m *MCPRuntimeManager) commitConnection(
	ref mcpServer.ServerID,
	generation uint64,
	resolved mcpServer.ResolvedServer,
	config mcpServer.RuntimeConfig,
	client ClientSession,
	snapshot mcpServer.MCPDiscoverySnapshot,
	now time.Time,
) bool {
	m.mu.Lock()
	defer m.mu.Unlock()

	state := m.sessions[ref]
	if m.closed ||
		state == nil ||
		state.generation != generation ||
		m.generations[ref] != generation {
		return false
	}

	m.sessions[ref] = &sessionState{
		server:            ref,
		catalog:           resolved.Catalog,
		version:           resolved.Version,
		generation:        generation,
		config:            cloneRuntimeConfig(config),
		status:            mcpServer.MCPServerStatusReady,
		client:            client,
		snapshot:          cloneSnapshot(snapshot),
		lastConnectedAt:   now,
		lastSyncedAt:      now,
		snapshotExpiresAt: now.Add(runtimeSnapshotTTL),
	}
	return true
}

func (m *MCPRuntimeManager) removeSession(
	ref mcpServer.ServerID,
) (*sessionState, *time.Timer, context.CancelFunc) {
	m.mu.Lock()
	m.generations[ref]++
	state := m.sessions[ref]
	timer := m.timers[ref]
	attempt := m.attempts[ref]
	delete(m.sessions, ref)
	delete(m.timers, ref)
	delete(m.attempts, ref)
	m.mu.Unlock()
	m.clearApprovalSession(ref)
	return state, timer, attempt.cancel
}

func (m *MCPRuntimeManager) clearApprovalSession(
	ref mcpServer.ServerID,
) {
	if m == nil {
		return
	}

	m.mu.RLock()
	cleaner := m.cleaner
	m.mu.RUnlock()

	if cleaner != nil {
		cleaner.ClearServer(ref)
	}
}

func (m *MCPRuntimeManager) setErrorIfCurrent(
	ref mcpServer.ServerID,
	generation uint64,
	err error,
) bool {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.closed || m.generations[ref] != generation {
		return false
	}
	state := m.sessions[ref]
	if state == nil {
		state = &sessionState{
			server:     ref,
			generation: generation,
		}
		m.sessions[ref] = state
	}
	if state.generation != generation {
		return false
	}
	state.status = mcpServer.MCPServerStatusError
	if err != nil {
		state.lastError = err.Error()
	}
	return true
}

func withMCPConnectTimeout(
	ctx context.Context,
	config mcpServer.RuntimeConfig,
) (context.Context, context.CancelFunc) {
	if _, hasDeadline := ctx.Deadline(); hasDeadline {
		return ctx, func() {}
	}

	timeout := defaultMCPConnectTimeout
	if config.Stdio != nil && config.Stdio.StartupTimeoutMS > 0 {
		timeout = time.Duration(config.Stdio.StartupTimeoutMS) *
			time.Millisecond
	}
	if config.StreamableHTTP != nil &&
		config.StreamableHTTP.TimeoutMS > 0 {
		timeout = time.Duration(config.StreamableHTTP.TimeoutMS) *
			time.Millisecond
	}
	if config.StreamableHTTP != nil &&
		config.StreamableHTTP.AuthMode == mcpServer.MCPHTTPAuthOAuth {
		timeout = max(timeout, defaultInteractiveMCPAuthTimeout)
	}
	return context.WithTimeout(ctx, timeout)
}

func withMCPRefreshTimeout(
	ctx context.Context,
) (context.Context, context.CancelFunc) {
	if _, hasDeadline := ctx.Deadline(); hasDeadline {
		return ctx, func() {}
	}
	return context.WithTimeout(ctx, defaultMCPRefreshTimeout)
}

func closeMCPClient(ctx context.Context, client ClientSession) (err error) {
	if client == nil {
		return nil
	}
	closeCtx, cancel := context.WithTimeout(
		context.WithoutCancel(ctx),
		5*time.Second,
	)
	defer cancel()
	backgroundutil.RunSafely(
		"MCP client cleanup",
		func() {
			err = client.Close(closeCtx)
		},
		func(failure backgroundutil.PanicFailureError) {
			err = failure
		},
	)
	return err
}

func (m *MCPRuntimeManager) scheduleRefresh(
	_ context.Context,
	ref mcpServer.ServerID,
) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.closed {
		return
	}
	if timer := m.timers[ref]; timer != nil {
		timer.Reset(mcpServer.NotificationRefreshDebounce)
		return
	}

	generation := m.generations[ref]
	var timer *time.Timer
	timer = backgroundutil.AfterFunc(
		mcpServer.NotificationRefreshDebounce,
		"MCP discovery refresh",
		func() {
			refreshCtx, cancel := context.WithTimeout(
				m.lifecycleContext,
				time.Minute,
			)
			defer cancel()

			m.mu.Lock()
			if m.timers[ref] == timer {
				delete(m.timers, ref)
			}
			m.mu.Unlock()

			_, _ = m.Refresh(refreshCtx, ref)
		},
		func(failure backgroundutil.PanicFailureError) {
			m.setErrorIfCurrent(ref, generation, failure)
		},
	)
	m.timers[ref] = timer
}

func runtimeSnapshot(
	state *sessionState,
) *mcpServer.MCPServerRuntimeSnapshot {
	snapshot := state.snapshot
	if state.status != mcpServer.MCPServerStatusReady &&
		!state.snapshotStillValid(time.Now().UTC()) {
		snapshot = mcpServer.MCPDiscoverySnapshot{Server: state.server}
	}
	output := &mcpServer.MCPServerRuntimeSnapshot{
		Server:                    state.server,
		Catalog:                   state.catalog,
		Status:                    state.status,
		Generation:                state.generation,
		LastError:                 state.lastError,
		NegotiatedProtocolVersion: snapshot.NegotiatedProtocolVersion,
		ServerInfo:                cloneImplementationInfo(snapshot.ServerInfo),
		ServerCapabilities:        cloneCapabilities(snapshot.ServerCapabilities),
		Instructions:              snapshot.Instructions,
		ToolCount:                 len(snapshot.Tools),
		ResourceCount:             len(snapshot.Resources),
		ResourceTemplateCount:     len(snapshot.ResourceTemplates),
		PromptCount:               len(snapshot.Prompts),
		SnapshotDigest:            snapshot.Digest,
	}
	if !state.lastConnectedAt.IsZero() {
		output.LastConnectedAt = state.lastConnectedAt.Format(time.RFC3339Nano)
	}
	if !state.lastSyncedAt.IsZero() {
		output.LastSyncedAt = state.lastSyncedAt.Format(time.RFC3339Nano)
	}
	return output
}

func (s *sessionState) snapshotStillValid(now time.Time) bool {
	if s == nil ||
		s.snapshot.Server == "" ||
		s.snapshot.Digest == "" ||
		s.snapshotExpiresAt.IsZero() {
		return false
	}
	if now.IsZero() {
		now = time.Now().UTC()
	}
	return now.Before(s.snapshotExpiresAt)
}

func normalizeSnapshot(
	snapshot *mcpServer.MCPDiscoverySnapshot,
	ref mcpServer.ServerID,
	now time.Time,
) {
	if snapshot == nil {
		return
	}
	sort.Slice(snapshot.Tools, func(left, right int) bool {
		return snapshot.Tools[left].ToolName < snapshot.Tools[right].ToolName
	})
	sort.Slice(snapshot.Resources, func(left, right int) bool {
		return snapshot.Resources[left].URI < snapshot.Resources[right].URI
	})
	sort.Slice(snapshot.ResourceTemplates, func(left, right int) bool {
		return snapshot.ResourceTemplates[left].URITemplate <
			snapshot.ResourceTemplates[right].URITemplate
	})
	sort.Slice(snapshot.Prompts, func(left, right int) bool {
		return snapshot.Prompts[left].PromptName < snapshot.Prompts[right].PromptName
	})
	snapshot.Server = ref
	for index := range snapshot.Tools {
		snapshot.Tools[index].Server = ref
	}
	for index := range snapshot.Resources {
		snapshot.Resources[index].Server = ref
	}
	for index := range snapshot.ResourceTemplates {
		snapshot.ResourceTemplates[index].Server = ref
	}
	for index := range snapshot.Prompts {
		snapshot.Prompts[index].Server = ref
	}
	snapshot.Digest = computeDiscoverySnapshotDigest(*snapshot)
	snapshot.SyncedAt = now.UTC().Format(time.RFC3339Nano)
}

func computeDiscoverySnapshotDigest(snap mcpServer.MCPDiscoverySnapshot) string {
	raw, err := jsonutil.EncodeToJSONRaw(discoverySnapshotDigestPayload{
		Server:                    snap.Server,
		NegotiatedProtocolVersion: snap.NegotiatedProtocolVersion,
		ServerInfo:                snap.ServerInfo,
		ServerCapabilities:        snap.ServerCapabilities,
		Instructions:              snap.Instructions,
		Tools:                     snap.Tools,
		Resources:                 snap.Resources,
		ResourceTemplates:         snap.ResourceTemplates,
		Prompts:                   snap.Prompts,
	})
	if err != nil {
		return ""
	}
	canonical, err := jsonutil.Canonicalize(raw)
	if err != nil {
		return ""
	}

	return string(mcpServer.DigestBytes(canonical))
}

func toolByName(
	snapshot mcpServer.MCPDiscoverySnapshot,
	name string,
) (mcpServer.MCPToolCapability, error) {
	for _, tool := range snapshot.Tools {
		if tool.ToolName == name {
			return cloneTool(tool), nil
		}
	}
	return mcpServer.MCPToolCapability{}, fmt.Errorf(
		"%w: MCP tool %q was not found",
		mcpServer.ErrMCPInvalidRuntimeRequest,
		name,
	)
}

func redactRuntimeError(err error, values ...[]string) error {
	if err == nil {
		return nil
	}
	message := err.Error()
	for _, value := range mergeSensitiveValues(values...) {
		message = strings.ReplaceAll(message, value, "[REDACTED]")
	}
	if message == err.Error() {
		return err
	}
	return redactedRuntimeError{message: message, cause: err}
}

type redactedRuntimeError struct {
	message string
	cause   error
}

func (e redactedRuntimeError) Error() string { return e.message }
func (e redactedRuntimeError) Unwrap() error { return e.cause }

func mergeSensitiveValues(groups ...[]string) []string {
	seen := make(map[string]struct{})
	values := make([]string, 0)

	for _, group := range groups {
		for _, value := range group {
			if value == "" || strings.TrimSpace(value) == "" {
				continue
			}
			if _, found := seen[value]; found {
				continue
			}
			seen[value] = struct{}{}
			values = append(values, value)
		}
	}

	sort.Slice(values, func(left, right int) bool {
		return len(values[left]) > len(values[right])
	})
	return values
}

func optionalMCPPageToken(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func paginateArtifactDiscoveryItems[T any](
	srv mcpServer.ServerID,
	snapshotDigest string,
	kind string,
	items []T,
	pageSize int,
	pageToken string,
) (out []T, next *string, err error) {
	start := 0

	if pageToken != "" {
		token, err := decodeArtifactDiscoveryPageToken(pageToken)
		if err != nil {
			return nil, nil, fmt.Errorf(
				"%w: invalid MCP discovery page token",
				mcpServer.ErrMCPInvalidRuntimeRequest,
			)
		}
		if token.Server != srv ||
			token.SnapshotDigest != snapshotDigest ||
			token.Kind != kind {
			return nil, nil, fmt.Errorf(
				"%w: stale MCP discovery page token",
				mcpServer.ErrMCPStaleReference,
			)
		}
		if token.PageSize <= 0 ||
			token.PageSize > mcpServer.MaxMCPServerPageSize ||
			token.Index < 0 ||
			token.Index > len(items) {
			return nil, nil, fmt.Errorf(
				"%w: invalid MCP discovery page token",
				mcpServer.ErrMCPInvalidRuntimeRequest,
			)
		}

		start = token.Index
		pageSize = token.PageSize
	} else {
		if pageSize <= 0 {
			pageSize = mcpServer.DefaultMCPPageSize
		}
		if pageSize > mcpServer.MaxMCPServerPageSize {
			pageSize = mcpServer.MaxMCPServerPageSize
		}
	}

	end := min(start+pageSize, len(items))
	out = append([]T(nil), items[start:end]...)
	if out == nil {
		out = []T{}
	}

	if end < len(items) {
		token, err := encodeArtifactDiscoveryPageToken(
			mcpServer.MCPDiscoveryPageToken{
				Server:         srv,
				SnapshotDigest: snapshotDigest,
				Kind:           kind,
				PageSize:       pageSize,
				Index:          end,
			},
		)
		if err != nil {
			return nil, nil, err
		}
		next = &token
	}

	return out, next, nil
}

func encodeArtifactDiscoveryPageToken(
	token mcpServer.MCPDiscoveryPageToken,
) (string, error) {
	raw, err := json.Marshal(token)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func decodeArtifactDiscoveryPageToken(
	value string,
) (mcpServer.MCPDiscoveryPageToken, error) {
	raw, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return mcpServer.MCPDiscoveryPageToken{}, err
	}

	var token mcpServer.MCPDiscoveryPageToken
	if err := json.Unmarshal(raw, &token); err != nil {
		return mcpServer.MCPDiscoveryPageToken{}, err
	}
	return token, nil
}

func cloneSessionState(input *sessionState) *sessionState {
	if input == nil {
		return nil
	}
	output := *input
	output.config = cloneRuntimeConfig(input.config)
	output.snapshot = cloneSnapshot(input.snapshot)
	return &output
}

func cloneRuntimeConfig(input mcpServer.RuntimeConfig) mcpServer.RuntimeConfig {
	output := input
	if input.Stdio != nil {
		value := *input.Stdio
		value.Args = append([]string(nil), input.Stdio.Args...)
		value.Env = maps.Clone(input.Stdio.Env)
		output.Stdio = &value
	}
	if input.StreamableHTTP != nil {
		value := *input.StreamableHTTP
		value.Headers = maps.Clone(input.StreamableHTTP.Headers)
		output.StreamableHTTP = &value
	}
	if input.Include != nil {
		value := *input.Include
		value.Tools = append([]string(nil), input.Include.Tools...)
		value.Resources = append([]string(nil), input.Include.Resources...)
		value.Prompts = append([]string(nil), input.Include.Prompts...)
		output.Include = &value
	}
	output.Policy = mcppolicy.Clone(input.Policy)
	output.SensitiveValues = append([]string(nil), input.SensitiveValues...)
	return output
}

func cloneSnapshot(
	input mcpServer.MCPDiscoverySnapshot,
) mcpServer.MCPDiscoverySnapshot {
	output := input
	output.ServerInfo = cloneImplementationInfo(input.ServerInfo)
	output.ServerCapabilities = cloneCapabilities(input.ServerCapabilities)

	output.Tools = make([]mcpServer.MCPToolCapability, len(input.Tools))
	for index, value := range input.Tools {
		output.Tools[index] = cloneTool(value)
	}

	output.Resources = append([]mcpServer.MCPResourceRef(nil), input.Resources...)
	for index := range output.Resources {
		output.Resources[index].Annotations = cloneAnyMap(
			input.Resources[index].Annotations,
		)
	}

	output.ResourceTemplates = append(
		[]mcpServer.MCPResourceTemplateRef(nil),
		input.ResourceTemplates...,
	)
	for index := range output.ResourceTemplates {
		output.ResourceTemplates[index].Arguments = maps.Clone(
			input.ResourceTemplates[index].Arguments,
		)
		output.ResourceTemplates[index].Annotations = cloneAnyMap(
			input.ResourceTemplates[index].Annotations,
		)
	}

	output.Prompts = append([]mcpServer.MCPPromptRef(nil), input.Prompts...)
	for index := range output.Prompts {
		output.Prompts[index].Arguments = maps.Clone(
			input.Prompts[index].Arguments,
		)
	}
	return output
}

func cloneTool(input mcpServer.MCPToolCapability) mcpServer.MCPToolCapability {
	output := input
	output.InputSchema = cloneAnyMap(input.InputSchema)
	output.OutputSchema = cloneAnyMap(input.OutputSchema)
	if input.Annotations != nil {
		value := *input.Annotations
		value.DestructiveHint = cloneBoolPointer(
			input.Annotations.DestructiveHint,
		)
		value.OpenWorldHint = cloneBoolPointer(
			input.Annotations.OpenWorldHint,
		)
		output.Annotations = &value
	}
	if input.App != nil {
		value := *input.App
		value.Visibility = append([]string(nil), input.App.Visibility...)
		output.App = &value
	}
	return output
}

func cloneImplementationInfo(
	input *mcpServer.MCPImplementationInfo,
) *mcpServer.MCPImplementationInfo {
	if input == nil {
		return nil
	}
	output := *input
	return &output
}

func cloneCapabilities(
	input *mcpServer.MCPServerCapabilitiesSummary,
) *mcpServer.MCPServerCapabilitiesSummary {
	if input == nil {
		return nil
	}
	output := *input
	output.Experimental = cloneAnyMap(input.Experimental)
	output.Extensions = cloneAnyMap(input.Extensions)
	return &output
}

func cloneBoolPointer(value *bool) *bool {
	if value == nil {
		return nil
	}
	copyValue := *value
	return &copyValue
}

func cloneAnyMap(input map[string]any) map[string]any {
	if input == nil {
		return nil
	}
	raw, err := json.Marshal(input)
	if err != nil {
		return maps.Clone(input)
	}
	var output map[string]any
	if err := json.Unmarshal(raw, &output); err != nil {
		return maps.Clone(input)
	}
	return output
}
