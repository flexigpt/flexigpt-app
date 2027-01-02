package main

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactbuiltin/toolcatalog"
	installFlow "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/agentpreferences"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/llmsupport"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/topology"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/workflowpreferences"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/workspace"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/workspacepreferences"
	"github.com/flexigpt/flexigpt-app/internal/sessionstore"
	"github.com/flexigpt/flexigpt-app/internal/userdata"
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

	backendAPI               *BackendAPI
	attachmentAPI            *AttachmentAPI
	logAPI                   *LogAPI
	settingStoreAPI          *SettingStoreWrapper
	userDataAPI              *UserDataWrapper
	sessionStoreAPI          *SessionStoreWrapper
	modelStoreAPI            *ModelStoreWrapper
	modelAggregateAPI        *ModelAggregateWrapper
	toolStoreAPI             *ToolStoreWrapper
	toolBuiltInInstaller     installFlow.HydrationInstaller
	modelBuiltInInstaller    installFlow.HydrationInstaller
	agentStoreAPI            *AgentStoreWrapper
	textStoreAPI             *TextStoreWrapper
	agentBuiltInInstaller    installFlow.HydrationInstaller
	skillStoreAPI            *SkillStoreWrapper
	skillBuiltInInstaller    installFlow.HydrationInstaller
	skillAggregateAPI        *SkillAggregateWrapper
	skillRuntimeAPI          *SkillRuntimeWrapper
	workflowBuiltInInstaller installFlow.HydrationInstaller
	mcpStoreAPI              *MCPStoreWrapper
	mcpRuntimeAPI            *MCPRuntimeWrapper
	mcpAggregateAPI          *MCPAggregateWrapper
	mcpBuiltInInstaller      installFlow.HydrationInstaller
	completionAPI            *CompletionWrapper
	workspaceStoreAPI        *WorkspaceStoreWrapper
	workspaceRuntimeAPI      *WorkspaceRuntimeWrapper
	sessionRuntimeAPI        *SessionRuntimeWrapper
	workflowSessionAPI       *WorkflowSessionWrapper

	artifactStoreSetup *artifactsetup.Handle

	dataBasePath string

	settingsDirPath string
	userDataDirPath string
	sessionsDirPath string

	artifactStoreDirPath string

	artifactInitializationError error
}

func (a *App) GetArtifactInitializationError() string {
	if a == nil || a.artifactInitializationError == nil {
		return ""
	}
	return a.artifactInitializationError.Error()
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
	if a.workflowSessionAPI != nil {
		a.workflowSessionAPI.setApplication(a.desktop)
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
	app.userDataDirPath = filepath.Join(
		app.dataBasePath,
		userdata.DirectoryName,
	)
	app.sessionsDirPath = filepath.Join(app.dataBasePath, "workflowsessions_v1")
	app.artifactStoreDirPath = filepath.Join(
		app.dataBasePath,
		storageName(
			topology.ApplicationStorageArtifactStoreDirectory,
		),
	)

	if app.settingsDirPath == "" ||
		app.userDataDirPath == "" ||
		app.sessionsDirPath == "" ||
		app.artifactStoreDirPath == "" {
		slog.Error(
			"invalid app path configuration",
			"artifactStoreDirPath", app.artifactStoreDirPath,
			"settingsDirPath", app.settingsDirPath,
			"userDataDirPath", app.userDataDirPath,
			"sessionsDirPath", app.sessionsDirPath,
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
	app.attachmentAPI = NewAttachmentAPI(app)
	app.backendAPI = NewBackendAPI(app.attachmentAPI)
	app.logAPI = NewLogAPI(nil)
	app.settingStoreAPI = &SettingStoreWrapper{}
	app.userDataAPI = &UserDataWrapper{}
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
	app.workflowSessionAPI = &WorkflowSessionWrapper{}

	if err := ensureAppPrivateDirectory(app.settingsDirPath); err != nil {
		slog.Error(
			"failed to create settings directory",
			"settings path", app.settingsDirPath,
			"error", err,
		)
		panic("failed to initialize app: could not create settings directory")
	}
	if err := ensureAppPrivateDirectory(app.userDataDirPath); err != nil {
		slog.Error(
			"failed to create userdata directory",
			"directory", app.userDataDirPath,
			"error", err,
		)
		panic("failed to initialize app: could not create userdata directory")
	}
	if err := ensureAppPrivateDirectory(app.sessionsDirPath); err != nil {
		slog.Error(
			"failed to create WorkflowSession directory",
			"sessionsPath", app.sessionsDirPath,
			"error", err,
		)
		panic(
			"failed to initialize app: could not create WorkflowSession directory",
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
		"userDataDirPath", app.userDataDirPath,
		"sessionsDirPath", app.sessionsDirPath,
		"artifactStoreDirPath", app.artifactStoreDirPath,
	)
	return app
}

func (a *App) initManagers() {
	sessionStore, err := sessionstore.New(a.sessionsDirPath)
	if err != nil {
		slog.Error(
			"couldn't initialize canonical session store",
			"directory", a.sessionsDirPath,
			"error", err,
		)
		panic(
			"failed to initialize managers: canonical session store initialization failed\n" +
				err.Error(),
		)
	}

	err = InitSessionStoreWrapper(
		a.sessionStoreAPI,
		sessionStore,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize canonical base session store",
			"directory", a.sessionsDirPath,
			"error", err,
		)
		_ = sessionStore.Close()
		panic("failed to initialize managers: canonical base session store initialization failed\n" + err.Error())
	}
	basePersistence, err := a.sessionStoreAPI.basePersistence()
	if err != nil {
		slog.Error(
			"couldn't initialize base session persistence",
			"directory", a.sessionsDirPath,
			"error", err,
		)
		_ = sessionStore.Close()
		panic(
			"failed to initialize managers: base session persistence initialization failed\n" +
				err.Error(),
		)
	}
	baseWorkflowBridge := newBaseWorkflowSessionBridge(basePersistence)

	slog.Info("canonical session store initialized", "directory", a.sessionsDirPath)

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
	workflowPreferences, err := workflowpreferences.New(
		artifactComposition.StoreOverlays,
	)
	if err != nil {
		panic(
			"failed to initialize managers: Workflow preference store initialization failed\n" +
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

	err = InitUserDataWrapper(
		a.userDataAPI,
		a.userDataDirPath,
		a.settingStoreAPI.store,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize userdata store",
			"directory", a.userDataDirPath,
			"error", err,
		)
		panic("failed to initialize managers: userdata store initialization failed\n" +
			err.Error())
	}
	slog.Info("userdata store initialized", "directory", a.userDataDirPath)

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

	a.workflowBuiltInInstaller, err = NewWorkflowBuiltInInstaller(
		artifactComposition.Topology,
	)
	if err != nil {
		slog.Error(
			"couldn't initialize workflow built-in installer",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: workflow built-in installer initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("workflow built-in installer initialized")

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
		a.workflowBuiltInInstaller,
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

	err = InitComposedBaseSessionRuntime(
		context.Background(),
		a.sessionRuntimeAPI,
		baseWorkflowBridge,
		basePersistence,
		sessionStore,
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
			"couldn't initialize BaseSession runtime",
			"error",
			err,
		)
		panic(
			"failed to initialize managers: BaseSession runtime initialization failed\n" +
				err.Error(),
		)
	}
	slog.Info("base session runtime initialized")

	workflowAdmission, err := newWorkflowSessionAdmission(
		artifactComposition.Artifacts,
		artifactSetup.Workflow,
		a.toolStoreAPI.api,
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
			"failed to initialize managers: WorkflowSession admission initialization failed\n" +
				err.Error(),
		)
	}

	defaultWorkflowResolver, err := workflowruntime.NewDefaultWorkflowSelector(
		artifactComposition.Catalog,
		artifactComposition.Artifacts,
		workflowPreferences,
		topology.BuiltinRootID(),
		llmsupport.DefaultWorkflowName,
	)
	if err != nil {
		panic(
			"failed to initialize managers: default Workflow selector initialization failed\n" +
				err.Error(),
		)
	}
	defaultWorkflow, err := defaultWorkflowResolver.ResolveDefaultWorkflow(
		context.Background(),
	)
	if err != nil {
		panic(
			"failed to initialize managers: resolve default Workflow failed\n" +
				err.Error(),
		)
	}
	ordinaryMessageWorkflow, err := defaultWorkflowResolver.ResolveFallbackWorkflow(
		context.Background(),
	)
	if err != nil {
		panic(
			"failed to initialize managers: resolve ordinary-message Workflow failed\n" +
				err.Error(),
		)
	}
	installedWorkflowCatalog, err := workflowruntime.NewArtifactWorkflowCatalog(
		artifactComposition.Roots,
		artifactComposition.Catalog,
		artifactComposition.Artifacts,
		*defaultWorkflow,
		workflowruntime.WithDefaultWorkflowResolver(defaultWorkflowResolver),
	)
	if err != nil {
		panic(
			"failed to initialize managers: WorkflowSession catalog initialization failed\n" +
				err.Error(),
		)
	}

	if err := InitComposedWorkflowSessionRuntime(
		a.ctx,
		a.workflowSessionAPI,
		sessionStore,
		WorkflowSessionParams{
			Events: newWorkflowSessionRuntimeEventPublisher(
				a.workflowSessionAPI,
			),
			Workflow:                workflowAdmission,
			BaseTurns:               a.sessionRuntimeAPI.baseSessionRuntime(),
			DirectTools:             a.sessionRuntimeAPI.directToolService(),
			DefaultWorkflow:         *defaultWorkflow,
			OrdinaryMessageWorkflow: *ordinaryMessageWorkflow,
			DefaultWorkflowResolver: defaultWorkflowResolver,
			Catalog:                 installedWorkflowCatalog,
			DefaultModelResolver: newModelAggregateDefaultModelResolver(
				a.modelAggregateAPI,
			),
		},
	); err != nil {
		closeErr := sessionStore.Close()
		panic(
			"failed to initialize managers: WorkflowSession runtime initialization failed\n" +
				errors.Join(err, closeErr).Error(),
		)
	}
	if err := a.workflowSessionAPI.setBaseSessionBridge(
		a.sessionRuntimeAPI.baseSessionRuntime(),
		baseWorkflowBridge,
	); err != nil {
		a.workflowSessionAPI.close()
		closeErr := sessionStore.Close()
		panic(
			"failed to initialize managers: BaseSession and WorkflowSession bridge initialization failed\n" +
				errors.Join(err, closeErr).Error(),
		)
	}

	slog.Info("workflow session runtime initialized", "directory", a.sessionsDirPath)
}

// shutdown is also used by fail-closed initialization and deferred cleanup.
func (a *App) shutdown(_ context.Context) {
	if a == nil {
		return
	}
	a.shutdownOnce.Do(a.closeManagers)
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

func (a *App) closeManagers() {
	if a.cancel != nil {
		a.cancel()
	}
	if a.workflowSessionAPI != nil {
		a.workflowSessionAPI.close()
	}
	if a.sessionRuntimeAPI != nil {
		a.sessionRuntimeAPI.close()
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
	if a.userDataAPI != nil {
		a.userDataAPI.close()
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
	a.workflowBuiltInInstaller = nil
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
