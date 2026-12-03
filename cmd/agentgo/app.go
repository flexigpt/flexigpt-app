package main

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/artifactbuiltin/toolcatalog"
	installFlow "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/agentpreferences"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/topology"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/workspace"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/workspacepreferences"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/adrg/xdg"
)

const (
	AppTitle                = "FlexiGPT"
	appPrivateDirectoryMode = 0o700
)

type App struct {
	ctx          context.Context
	cancel       context.CancelFunc
	desktop      *application.App
	window       *application.WebviewWindow
	shutdownOnce sync.Once

	settingStoreAPI       *SettingStoreWrapper
	sessionStoreAPI       *SessionStoreWrapper
	modelStoreAPI         *ModelStoreWrapper
	modelAggregateAPI     *ModelAggregateWrapper
	toolStoreAPI          *ToolStoreWrapper
	toolBuiltInInstaller  installFlow.HydrationInstaller
	modelBuiltInInstaller installFlow.HydrationInstaller
	agentStoreAPI         *AgentStoreWrapper
	textStoreAPI          *TextStoreWrapper
	agentBuiltInInstaller installFlow.HydrationInstaller
	skillStoreAPI         *SkillStoreWrapper
	skillBuiltInInstaller installFlow.HydrationInstaller
	skillAggregateAPI     *SkillAggregateWrapper
	skillRuntimeAPI       *SkillRuntimeWrapper
	mcpStoreAPI           *MCPStoreWrapper
	mcpRuntimeAPI         *MCPRuntimeWrapper
	mcpAggregateAPI       *MCPAggregateWrapper
	mcpBuiltInInstaller   installFlow.HydrationInstaller
	completionAPI         *CompletionWrapper
	workspaceStoreAPI     *WorkspaceStoreWrapper
	workspaceRuntimeAPI   *WorkspaceRuntimeWrapper
	sessionRuntimeAPI     *SessionRuntimeWrapper
	sessionV3RuntimeAPI   *SessionV3Wrapper

	artifactStoreSetup *artifactsetup.Handle

	dataBasePath string

	settingsDirPath   string
	sessionsV3DirPath string

	artifactStoreDirPath string

	artifactInitializationError error
}

// ServiceStartup only attaches the Wails transport. Managers have already
// been initialized, including protected topology and mutable-root baselines.
func (a *App) ServiceStartup(
	_ context.Context,
	_ application.ServiceOptions,
) error {
	if a.desktop == nil || a.window == nil {
		return errors.New("wails application is not initialized")
	}
	if a.sessionRuntimeAPI != nil {
		a.sessionRuntimeAPI.setApplication(a.ctx, a.desktop)
	}
	if a.sessionV3RuntimeAPI != nil {
		a.sessionV3RuntimeAPI.setApplication(a.desktop)
	}
	return nil
}

func (a *App) ServiceShutdown() error {
	a.shutdown(context.Background())
	return nil
}

func newApp() *App {
	if xdg.DataHome == "" {
		slog.Error(
			"could not resolve xdg data paths",
			"xdg data dir", xdg.DataHome,
		)
		panic("failed to initialize app: xdg paths not set")
	}

	ctx, cancel := context.WithCancel(context.Background())
	app := &App{ctx: ctx, cancel: cancel}
	storageName := topology.MustApplicationStorageName
	app.dataBasePath = filepath.Join(
		xdg.DataHome,
		storageName(topology.ApplicationStorageDataDirectory),
	)

	app.settingsDirPath = filepath.Join(
		app.dataBasePath,
		storageName(topology.ApplicationStorageSettingsDirectory),
	)
	app.sessionsV3DirPath = filepath.Join(app.dataBasePath, "sessions_v3")
	app.artifactStoreDirPath = filepath.Join(
		app.dataBasePath,
		storageName(
			topology.ApplicationStorageArtifactStoreDirectory,
		),
	)

	if app.settingsDirPath == "" ||
		app.sessionsV3DirPath == "" ||
		app.artifactStoreDirPath == "" {
		slog.Error(
			"invalid app path configuration",
			"artifactStoreDirPath", app.artifactStoreDirPath,
			"settingsDirPath", app.settingsDirPath,
			"sessionsV3DirPath", app.sessionsV3DirPath,
		)
		panic("failed to initialize app: invalid path configuration")
	}
	if err := ensureAppPrivateDirectory(app.dataBasePath); err != nil {
		slog.Error(
			"failed to create application data directory",
			"path", app.dataBasePath,
			"error", err,
		)
		panic("failed to initialize app: could not create application data directory")
	}

	// Wails needs some instance of a struct to create bindings from its methods.
	// Therefore, the pattern followed is to create a hollow struct in new and then init in startup.
	app.settingStoreAPI = &SettingStoreWrapper{}
	app.sessionStoreAPI = &SessionStoreWrapper{}
	app.modelStoreAPI = &ModelStoreWrapper{}
	app.modelAggregateAPI = &ModelAggregateWrapper{}
	app.toolStoreAPI = &ToolStoreWrapper{}
	app.skillStoreAPI = &SkillStoreWrapper{}
	app.skillAggregateAPI = &SkillAggregateWrapper{}
	app.agentStoreAPI = &AgentStoreWrapper{}
	app.textStoreAPI = &TextStoreWrapper{}
	app.skillRuntimeAPI = &SkillRuntimeWrapper{}
	app.mcpStoreAPI = &MCPStoreWrapper{}
	app.mcpRuntimeAPI = &MCPRuntimeWrapper{}
	app.mcpAggregateAPI = &MCPAggregateWrapper{}
	app.completionAPI = &CompletionWrapper{}
	app.workspaceStoreAPI = &WorkspaceStoreWrapper{}
	app.workspaceRuntimeAPI = &WorkspaceRuntimeWrapper{}
	app.sessionRuntimeAPI = &SessionRuntimeWrapper{}
	app.sessionV3RuntimeAPI = &SessionV3Wrapper{}

	if err := ensureAppPrivateDirectory(app.settingsDirPath); err != nil {
		slog.Error(
			"failed to create settings directory",
			"settings path", app.settingsDirPath,
			"error", err,
		)
		panic("failed to initialize app: could not create settings directory")
	}
	if err := ensureAppPrivateDirectory(app.sessionsV3DirPath); err != nil {
		slog.Error(
			"failed to create Session v3 directory",
			"sessionsV3Path", app.sessionsV3DirPath,
			"error", err,
		)
		panic(
			"failed to initialize app: could not create Session v3 directory",
		)
	}

	if err := ensureAppPrivateDirectory(app.artifactStoreDirPath); err != nil {

		slog.Error(
			"failed to create artifact store directory",
			"artifactStoreDirPath", app.artifactStoreDirPath,
			"error", err,
		)
		panic("failed to initialize app: could not create artifact store directory")
	}

	slog.Info(
		"flexiGPT paths initialized",
		"app data", app.dataBasePath,
		"settingsDirPath", app.settingsDirPath,
		"sessionsV3DirPath", app.sessionsV3DirPath,
		"artifactStoreDirPath", app.artifactStoreDirPath,
	)
	return app
}

func (a *App) Ping() string {
	return "pong"
}

func (a *App) GetAppVersion() string {
	return Version
}

func (a *App) GetArtifactInitializationError() string {
	if a == nil || a.artifactInitializationError == nil {
		return ""
	}
	return a.artifactInitializationError.Error()
}

// stopAfterArtifactInitializationFailure leaves the application in a
// fail-closed state. Protected topology installation and mutable-root
// baseline provisioning must complete before ordinary Artifact writers can be
// exposed through Wails wrappers.
//
// GetArtifactInitializationError remains available to the frontend after the
// dependent wrappers and Store have been closed.
func (a *App) stopAfterArtifactInitializationFailure(cause error) {
	if a == nil || cause == nil {
		return
	}
	a.artifactInitializationError = errors.Join(
		a.artifactInitializationError,
		cause,
	)
	a.shutdown(context.Background())
}

func ensureAppPrivateDirectory(location string) error {
	return os.MkdirAll(
		location,
		os.FileMode(appPrivateDirectoryMode),
	)
}

func (a *App) initManagers() {
	sessionV3Store, err := sessionstorev3.New(a.sessionsV3DirPath)
	if err != nil {
		slog.Error(
			"couldn't initialize canonical session store",
			"directory", a.sessionsV3DirPath,
			"error", err,
		)
		panic(
			"failed to initialize managers: canonical session store initialization failed\n" +
				err.Error(),
		)
	}

	err = InitSessionStoreWrapperWithCanonicalStore(
		a.sessionStoreAPI,
		sessionV3Store.V2Compatibility(),
		sessionV3Store,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize v2 session compatibility store",
			"directory", a.sessionsV3DirPath,
			"error", err,
		)
		_ = sessionV3Store.Close()
		panic("failed to initialize managers: v2 session compatibility store initialization failed\n" + err.Error())
	}
	basePersistence, err := a.sessionStoreAPI.basePersistence()
	if err != nil {
		slog.Error(
			"couldn't initialize base session persistence",
			"directory", a.sessionsV3DirPath,
			"error", err,
		)
		_ = sessionV3Store.Close()
		panic(
			"failed to initialize managers: base session persistence initialization failed\n" +
				err.Error(),
		)
	}
	baseWorkflowBridge := newBaseWorkflowSessionBridge(basePersistence)

	slog.Info("canonical session store initialized", "directory", a.sessionsV3DirPath)

	artifactSetup, err := artifactsetup.OpenArtifactStore(
		context.Background(),
		a.artifactStoreDirPath,
	)
	if err != nil {
		slog.Error(
			"couldn't compose artifact store",
			"directory", a.artifactStoreDirPath,
			"error", err,
		)
		panic(
			"failed to initialize managers: artifact store composition failed\n" +
				err.Error(),
		)
	}

	a.artifactStoreSetup = artifactSetup
	artifactComposition := artifactSetup.Store

	artifactCompositionResolver := artifactSetup.LLM.Composition()
	artifactInterpretations := artifactSetup.LLM.Interpretations()
	agentPreferences, err := agentpreferences.New(
		artifactComposition.StoreOverlays,
	)
	if err != nil {
		panic(
			"failed to initialize managers: Agent preference store initialization failed\n" +
				err.Error(),
		)
	}
	workspacePreferences, err := workspacepreferences.New(
		artifactComposition.StoreOverlays,
	)
	if err != nil {
		panic(
			"failed to initialize managers: Workspace preference store initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("artifact store initialized", "directory", a.artifactStoreDirPath)

	err = InitTextStoreWrapper(
		a.textStoreAPI,
		artifactComposition.Resources,
		artifactComposition.Protection,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize Text service",
			"error",
			err,
		)
		panic("failed to initialize managers: Text service initialization failed\n" + err.Error())
	}

	err = InitSettingStoreWrapper(a.settingStoreAPI, a.settingsDirPath)
	if err != nil {
		slog.Error(
			"couldn't initialize settings store",
			"directory", a.settingsDirPath,
			"error", err,
		)
		panic("failed to initialize managers: settings store initialization failed\n" + err.Error())
	}
	slog.Info("settings store initialized", "directory", a.settingsDirPath)

	err = InitCompletionWrapper(
		a.completionAPI,
		a.settingStoreAPI.store,
	)
	if err != nil {
		panic(
			"failed to initialize managers: provider runtime initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("provider runtime initialized")

	toolBuiltinCatalog, err := ToolBuiltinCatalog()
	if err != nil {
		slog.Error(
			"couldn't load generated Tool built-in catalog",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: Tool built-in catalog initialization failed\n" +
				err.Error(),
		)
	}
	toolAdapter, err := toolcatalog.NewAdapter()
	if err != nil {
		slog.Error(
			"couldn't load generated Tool built-in adapter",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: Tool built-in catalog adapter initialization failed\n" +
				err.Error(),
		)
	}

	err = InitToolStoreWrapper(
		a.toolStoreAPI,
		toolAdapter,
		artifactComposition.Sources,
		artifactComposition.Refresh,
		artifactComposition.Artifacts,
		artifactComposition.ManagedPackages,
		artifactComposition.Protection,
		artifactComposition.Catalog,
		artifactComposition.Definitions,
		toolBuiltinCatalog,
		artifactCompositionResolver,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize artifact-backed Tool Store",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: Tool Store initialization failed\n" +
				err.Error(),
		)
	}

	a.toolBuiltInInstaller, err = NewToolBuiltInInstaller(
		artifactComposition.Topology,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize Tool built-in installer",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: Tool built-in installer initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("artifact-backed Tool store, runtime, and aggregate initialized")

	modelInstaller, modelRuntime, err := initModelWrappers(
		a.ctx,
		a.modelStoreAPI,
		a.modelAggregateAPI,
		artifactComposition.Sources,
		artifactComposition.Refresh,
		artifactComposition.Artifacts,
		artifactComposition.Roots,
		artifactComposition.ManagedPackages,
		artifactComposition.Protection,
		artifactComposition.ProtectedOverlays,
		artifactComposition.SecretBindings,
		artifactComposition.SecretRuntime,
		artifactComposition.ArtifactCleanup,
		artifactComposition.StoreOverlays,
		artifactComposition.Catalog,
		artifactComposition.Definitions,
		artifactComposition.Topology,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize artifact-backed Model Store",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: Model Store initialization failed\n" +
				err.Error(),
		)
	}
	a.modelBuiltInInstaller = modelInstaller
	slog.Info("artifact-backed Model Store and aggregate initialized")

	err = InitSkillStoreWrapper(
		a.skillStoreAPI,
		artifactComposition.Roots,
		artifactComposition.Sources,
		artifactComposition.Refresh,
		artifactComposition.Artifacts,
		artifactComposition.Catalog,
		artifactComposition.Resources,
		artifactComposition.ManagedPackages,
		artifactComposition.Protection,
		artifactComposition.Definitions,
		artifactCompositionResolver,
		artifactComposition.TrustedNativeResources,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize Skill Store consumer API",
			"error", err,
		)
		panic("failed to initialize managers: Skill store initialization failed\n" + err.Error())
	}
	slog.Info("skill store consumer API initialized")

	skillBaselineEnsurer := a.skillStoreAPI.api

	a.skillBuiltInInstaller, err = NewSkillBuiltInInstaller(
		artifactComposition.Topology,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize Skill built-in installer",
			"error", err,
		)
		panic("failed to initialize managers: Skill built-in installer initialization failed\n" + err.Error())
	}
	slog.Info("skill built-in installer initialized")

	err = InitAgentStoreWrapper(
		a.agentStoreAPI,
		artifactComposition.Roots,
		artifactComposition.Catalog,
		artifactComposition.Sources,
		artifactComposition.Refresh,
		artifactComposition.Artifacts,
		artifactComposition.Resources,
		artifactComposition.ManagedPackages,
		artifactComposition.Protection,
		artifactComposition.Definitions,
		artifactCompositionResolver,
		artifactInterpretations,
		agentPreferences,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize agent Store consumer API",
			"error",
			err,
		)
		panic("failed to initialize managers: agent Store initialization failed\n" + err.Error())
	}
	slog.Info("agent store consumer API initialized")

	agentBaselineEnsurer := a.agentStoreAPI.api

	a.agentBuiltInInstaller, err = NewAgentBuiltInInstaller(
		artifactComposition.Topology,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize agent built-in installer",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: agent built-in installer initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("agent built-in installer initialized")

	skillInference, err := initSkillRuntimeWrappers(
		a.skillAggregateAPI,
		artifactComposition.Artifacts,
		artifactComposition.Catalog,
		artifactComposition.Resources,
		artifactComposition.TrustedNativeResources,
		a.skillRuntimeAPI,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize Skill aggregate and runtime",
			"error", err,
		)
		panic(
			"failed to initialize managers: Skill aggregate initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("skill aggregate and runtime initialized")

	mcpInstaller, _, err := initMCPWrappers(
		context.Background(),
		a.mcpStoreAPI,
		a.mcpRuntimeAPI,
		a.mcpAggregateAPI,
		artifactComposition.Roots,
		artifactComposition.Sources,
		artifactComposition.Refresh,
		artifactComposition.Artifacts,
		artifactComposition.Catalog,
		artifactComposition.Definitions,
		artifactComposition.Resources,
		artifactComposition.ManagedPackages,
		artifactComposition.Protection,
		artifactComposition.ProtectedOverlays,
		artifactComposition.StoreOverlays,
		artifactComposition.SecretBindings,
		artifactComposition.SecretRuntime,
		artifactComposition.ArtifactCleanup,
		artifactComposition.Topology,
		artifactCompositionResolver,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize mcp host",
			"artifactStoreDirectory", a.artifactStoreDirPath,
			"error", err,
		)
		panic("failed to initialize managers: artifact-backed mcp initialization failed\n" + err.Error())
	}
	a.mcpBuiltInInstaller = mcpInstaller
	slog.Info("artifact-backed mcp host initialized")

	mcpBaselineEnsurer := a.mcpStoreAPI.api

	workspaceConfig, err := workspace.DefaultWorkspaceConfig()
	if err != nil {
		panic(
			"failed to initialize managers: Workspace default policy setup failed\n" +
				err.Error(),
		)
	}

	err = InitWorkspaceWrappers(
		a.workspaceStoreAPI,
		a.workspaceRuntimeAPI,
		artifactComposition.Roots,
		artifactComposition.Sources,
		artifactComposition.Refresh,
		artifactComposition.Artifacts,
		artifactComposition.Catalog,
		artifactComposition.Resources,
		artifactComposition.TrustedNativeResources,
		artifactCompositionResolver,
		workspaceConfig,
		a.mcpStoreAPI.api,
		workspacePreferences,
		func(ctx context.Context, rootID rootModel.RootID) error {
			return artifactsetup.EnsureRootBaselines(
				ctx,
				rootID,
				skillBaselineEnsurer,
				mcpBaselineEnsurer,
				agentBaselineEnsurer,
			)
		},
	)
	if err != nil {
		slog.Error(
			"couldn't initialize Workspace APIs",
			"error", err,
		)
		panic("failed to initialize managers: workspace initialization failed\n" + err.Error())
	}
	slog.Info("workspace consumer, runtime engine, and aggregate APIs initialized")

	err = artifactsetup.EnsureBuiltInTopology(
		context.Background(),
		artifactComposition.Topology,
		a.toolBuiltInInstaller,
		a.modelBuiltInInstaller,
		a.skillBuiltInInstaller,
		a.mcpBuiltInInstaller,
		a.agentBuiltInInstaller,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize shared built-in topology",
			"error",
			err,
		)
		a.stopAfterArtifactInitializationFailure(err)
		return
	}
	slog.Info("shared built-in artifact topology initialized")

	err = artifactsetup.EnsureMutableRootBaselines(
		context.Background(),
		artifactComposition.Roots,
		artifactComposition.Protection,
		skillBaselineEnsurer,
		mcpBaselineEnsurer,
		agentBaselineEnsurer,
	)
	if err != nil {
		slog.Error(
			"couldn't provision user Artifact baseline Plugins",
			"error",
			err,
		)
		a.stopAfterArtifactInitializationFailure(err)
		return
	}
	slog.Info("user Artifact baseline Plugins initialized")

	providerPublisher := a.completionAPI.providersetAPI
	if err := a.modelAggregateAPI.setProviderRuntimePublisher(
		providerPublisher,
	); err != nil {
		panic(
			"failed to initialize managers: Model Provider runtime publisher binding failed\n" +
				err.Error(),
		)
	}

	// Hydration and publisher binding must finish before restoring Providers.
	err = initModelProviderRuntime(
		context.Background(),
		a.modelStoreAPI,
		modelRuntime,
		providerPublisher,
	)
	if err != nil {
		slog.Error("couldn't initialize Model Provider runtime", "error", err)
		a.artifactInitializationError = errors.Join(
			a.artifactInitializationError,
			err,
		)
	} else {
		slog.Info("model Provider runtime initialized")
	}

	err = InitComposedSessionRuntime(
		context.Background(),
		a.sessionRuntimeAPI,
		baseWorkflowBridge,
		basePersistence,
		sessionV3Store,
		a.completionAPI,
		modelRuntime,
		artifactComposition.Artifacts,
		a.toolStoreAPI,
		a.mcpRuntimeAPI,
		skillInference,
		a.skillRuntimeAPI,
		a.agentStoreAPI,
		a.workspaceStoreAPI,
		a.textStoreAPI,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize Session/Run runtime",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: Session/Run runtime initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("session runtime initialized")

	workflowAdmission, workflowBindings, err := newSessionV3WorkflowAdmission(
		artifactComposition.Artifacts,
		artifactCompositionResolver,
		a.toolStoreAPI.api,
		toolAdapter,
		modelRuntime,
		a.agentStoreAPI.api,
		a.mcpRuntimeAPI.runtime,
		a.workspaceStoreAPI.api,
		a.textStoreAPI.service,
		skillInference,
		a.skillRuntimeAPI.service,
	)
	if err != nil {
		panic(
			"failed to initialize managers: Session v3 Workflow admission initialization failed\n" +
				err.Error(),
		)
	}
	if err := registerApplicationWorkflowBindings(
		workflowBindings,
	); err != nil {
		panic(
			"failed to initialize managers: session v3 workflow binding registration failed\n" +
				err.Error(),
		)
	}

	if err := InitComposedSessionV3Runtime(
		a.ctx,
		a.sessionV3RuntimeAPI,
		sessionV3Store,
		SessionV3Params{
			Artifacts:        artifactComposition.Artifacts,
			Providers:        providerPublisher,
			Models:           modelRuntime,
			Agents:           a.agentStoreAPI.api,
			Workspaces:       a.workspaceStoreAPI.api,
			Texts:            a.textStoreAPI.service,
			Tools:            a.toolStoreAPI.api,
			ToolCaller:       toolAdapter,
			SkillResolver:    skillInference,
			SkillRuntime:     a.skillRuntimeAPI.service,
			MCPRuntime:       a.mcpRuntimeAPI.runtime,
			MCPBridge:        a.mcpRuntimeAPI.toolBridge,
			Events:           a.sessionV3RuntimeAPI,
			Workflow:         workflowAdmission,
			WorkflowBindings: workflowBindings,
		},
	); err != nil {
		closeErr := sessionV3Store.Close()
		panic(
			"failed to initialize managers: Session v3 runtime initialization failed\n" +
				errors.Join(err, closeErr).Error(),
		)
	}
	if err := a.sessionV3RuntimeAPI.setBaseSessionBridge(
		a.sessionRuntimeAPI.baseRuntime(),
		baseWorkflowBridge,
	); err != nil {
		a.sessionV3RuntimeAPI.close()
		closeErr := sessionV3Store.Close()
		panic(
			"failed to initialize managers: BaseSession and WorkflowSession bridge initialization failed\n" +
				errors.Join(err, closeErr).Error(),
		)
	}

	slog.Info("session v3 runtime initialized", "directory", a.sessionsV3DirPath)
}

// shutdown is also used by fail-closed initialization and deferred cleanup.
func (a *App) shutdown(_ context.Context) {
	if a == nil {
		return
	}
	a.shutdownOnce.Do(a.closeManagers)
}

func (a *App) closeManagers() {
	if a.cancel != nil {
		a.cancel()
	}
	// Perform any teardown here.
	// Stop background goroutines + flushes for stores that need it.
	if a.sessionRuntimeAPI != nil {
		a.sessionRuntimeAPI.close()
	}
	if a.sessionV3RuntimeAPI != nil {
		a.sessionV3RuntimeAPI.close()
	}
	if a.sessionStoreAPI != nil {
		a.sessionStoreAPI.close()
	}
	if a.completionAPI != nil {
		a.completionAPI.close()
	}
	if a.mcpAggregateAPI != nil {
		a.mcpAggregateAPI.close()
	}
	if a.mcpRuntimeAPI != nil {
		a.mcpRuntimeAPI.close()
	}
	if a.mcpStoreAPI != nil {
		a.mcpStoreAPI.close()
	}
	if a.settingStoreAPI != nil {
		a.settingStoreAPI.close()
	}
	if a.skillAggregateAPI != nil {
		a.skillAggregateAPI.close()
	}
	if a.skillRuntimeAPI != nil {
		a.skillRuntimeAPI.close()
	}
	if a.textStoreAPI != nil {
		a.textStoreAPI.close()
	}
	if a.agentStoreAPI != nil {
		a.agentStoreAPI.close()
	}
	if a.workspaceRuntimeAPI != nil {
		a.workspaceRuntimeAPI.close()
	}
	if a.workspaceStoreAPI != nil {
		a.workspaceStoreAPI.close()
	}
	if a.skillStoreAPI != nil {
		a.skillStoreAPI.close()
	}
	if a.toolStoreAPI != nil {
		a.toolStoreAPI.close()
	}
	if a.modelAggregateAPI != nil {
		a.modelAggregateAPI.close()
	}
	if a.modelStoreAPI != nil {
		a.modelStoreAPI.close()
	}
	a.skillBuiltInInstaller = nil
	a.mcpBuiltInInstaller = nil
	a.agentBuiltInInstaller = nil
	a.modelBuiltInInstaller = nil
	a.toolBuiltInInstaller = nil
	if a.artifactStoreSetup != nil {
		if err := a.artifactStoreSetup.Close(); err != nil {
			slog.Error(
				"close artifact store setup",
				"error",
				err,
			)
		}
		a.artifactStoreSetup = nil
	}
}
