// Package workflowruntime compiles planning-owned Workflow Artifact closures
// into runtime-neutral Session v3 WorkflowProgram snapshots. It does not
// execute Workflow behavior.
package workflowruntime

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workbinding"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/cryptoutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

const (
	InterpreterID      = workflowsessionRuntime.WorkflowInterpreterID
	InterpreterVersion = workflowsessionRuntime.WorkflowInterpreterVersion

	bindingKindService  = "service"
	bindingKindActivity = "activity"
	bindingKeySeparator = ":"
)

var ErrBindingUnavailable = errors.New("workflow target binding is unavailable")

// ToolTargetInspector is the narrow setup-domain boundary used during
// admission to prevent provider-managed SDK Tools from becoming local Tool
// WorkItems. It resolves only a pinned Tool target and exposes no Artifact
// implementation details to Session Runtime.
type ToolTargetInspector interface {
	IsProviderManagedWorkflowTool(
		ctx context.Context,
		pin workflowsessionRuntime.ArtifactPin,
	) (bool, error)
}

// WorkflowMCPToolPreparer owns setup-time MCP Tool discovery and readiness
// preparation. It returns semantic facts only and never exposes a client or
// private connection handle to Workflow Runtime.
type WorkflowMCPToolPreparer interface {
	PrepareWorkflowMCPTool(
		ctx context.Context,
		server workflowsessionRuntime.ArtifactPin,
		toolName string,
	) (workflowsessionRuntime.WorkflowMCP, error)
}

// WorkflowInvocationTargetCapabilities describe the current typed Workflow
// transport that a Model or Agent adapter can bind. These are setup-owned
// adapter facts, not a Model or Agent domain contract.
type WorkflowInvocationTargetCapabilities struct {
	Modes             []workflowsessionRuntime.WorkflowCallMode
	ContextForms      []string
	InputPorts        bool
	OutputPorts       bool
	StreamOutputPorts bool
}

// WorkflowInvocationTargetAdapter verifies a current Model or Agent target
// through existing domain APIs. Domain APIs remain independent of Workflow.
type WorkflowInvocationTargetAdapter interface {
	AdmitWorkflowModelTarget(
		ctx context.Context,
		pin workflowsessionRuntime.ArtifactPin,
	) error
	AdmitWorkflowAgentTarget(
		ctx context.Context,
		pin workflowsessionRuntime.ArtifactPin,
	) error
	ModelInvocationCapabilities() WorkflowInvocationTargetCapabilities
	AgentInvocationCapabilities() WorkflowInvocationTargetCapabilities
	ResolveWorkflowAgentOwnerModel(
		ctx context.Context,
		agent workflowsessionRuntime.ArtifactPin,
	) (workflowsessionRuntime.ArtifactPin, error)
	PrepareWorkflowModelInvocation(
		ctx context.Context,
		model workflowsessionRuntime.ArtifactPin,
	) (workflowsessionRuntime.WorkflowPreparedInvocation, error)
	PrepareWorkflowAgentInvocation(
		ctx context.Context,
		agent workflowsessionRuntime.ArtifactPin,
	) (workflowsessionRuntime.WorkflowPreparedInvocation, error)
}

type WorkflowCallInvocationTargetAdapter interface {
	PrepareWorkflowModelCallInvocation(
		ctx context.Context,
		model workflowsessionRuntime.ArtifactPin,
		defaults *workflowsessionRuntime.SessionDefaultsOverride,
	) (workflowsessionRuntime.WorkflowPreparedInvocation, error)
	PrepareWorkflowAgentCallInvocation(
		ctx context.Context,
		agent workflowsessionRuntime.ArtifactPin,
		defaults *workflowsessionRuntime.SessionDefaultsOverride,
	) (workflowsessionRuntime.WorkflowPreparedInvocation, error)
}

// Registered binding contracts are runtime-neutral. They are aliases here so
// existing setup composition can register domains without making domains
// import this Artifact-planning package.
type (
	WorkBinding                 = workbinding.Binding
	WorkBindingRequest          = workbinding.Request
	WorkBindingWaitRequest      = workbinding.WaitRequest
	WorkBindingBindResult       = workbinding.BindResult
	WorkBindingPortCapabilities = workbinding.PortCapabilities
	WorkBindingPortCapability   = workbinding.PortCapability
)

type BindingRegistry struct {
	mu       sync.RWMutex
	bindings map[string]WorkBinding
}

func NewBindingRegistry() *BindingRegistry {
	return &BindingRegistry{
		bindings: map[string]WorkBinding{},
	}
}

func (r *BindingRegistry) RegisterService(
	value WorkBinding,
) error {
	return r.register(bindingKindService, value)
}

func (r *BindingRegistry) RegisterActivity(
	value WorkBinding,
) error {
	return r.register(bindingKindActivity, value)
}

func (r *BindingRegistry) Service(
	id string,
) (WorkBinding, bool) {
	return r.get(bindingKindService, id)
}

func (r *BindingRegistry) Activity(
	id string,
) (WorkBinding, bool) {
	return r.get(bindingKindActivity, id)
}

func (r *BindingRegistry) register(
	kind string,
	value WorkBinding,
) error {
	if r == nil ||
		value == nil ||
		value.ID() == "" ||
		value.Version() == "" {
		return errors.New("invalid workflow runtime binding")
	}
	effect := value.Effect()
	if err := effect.Validate(); err != nil {
		return fmt.Errorf(
			"workflow %s binding %q effect: %w",
			kind,
			value.ID(),
			err,
		)
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	key := kind + bindingKeySeparator + value.ID()
	if _, found := r.bindings[key]; found {
		return fmt.Errorf(
			"duplicate workflow %s binding %q",
			kind,
			value.ID(),
		)
	}
	r.bindings[key] = value
	return nil
}

func (r *BindingRegistry) get(
	kind string,
	id string,
) (WorkBinding, bool) {
	if r == nil {
		return nil, false
	}

	r.mu.RLock()
	value, found := r.bindings[kind+bindingKeySeparator+id]
	r.mu.RUnlock()
	return value, found
}

type Admission struct {
	workflows   *workflowAPI.Service
	artifacts   artifact.API
	bindings    *BindingRegistry
	tools       ToolTargetInspector
	mcpTools    WorkflowMCPToolPreparer
	invocations WorkflowInvocationTargetAdapter
}

func NewAdmission(
	workflows *workflowAPI.Service,
	artifacts artifact.API,
	bindings *BindingRegistry,
	tools ToolTargetInspector,
	mcpTools WorkflowMCPToolPreparer,
	invocationAdapters ...WorkflowInvocationTargetAdapter,
) (*Admission, error) {
	if workflows == nil ||
		artifacts == nil ||
		bindings == nil ||
		tools == nil ||
		mcpTools == nil {
		return nil, errors.New(
			"workflow admission dependencies are incomplete",
		)
	}
	if len(invocationAdapters) > 1 {
		return nil, errors.New(
			"workflow admission has more than one model and agent invocation adapter",
		)
	}
	var invocations WorkflowInvocationTargetAdapter
	if len(invocationAdapters) == 1 {
		invocations = invocationAdapters[0]
		if adapter, ok := invocations.(*ModelAgentInvocationAdapter); ok && adapter != nil {
			if preparer, ok := mcpTools.(contributionruntime.MCPContributionPreparer); ok && preparer != nil {
				adapter.setDefaultMCPPreparer(preparer)
			}
		}
	}
	return &Admission{
		workflows:   workflows,
		artifacts:   artifacts,
		bindings:    bindings,
		tools:       tools,
		mcpTools:    mcpTools,
		invocations: invocations,
	}, nil
}

// PreparationRequest is the setup-owned request for one input-bound Workflow
// ProgramSnapshot. Session Runtime never receives this selection request.
type PreparationRequest struct {
	Workflow           workflowsessionRuntime.ArtifactSelection
	Input              jsonutil.CanonicalValue
	InvocationDefaults *workflowsessionRuntime.SessionDefaults
}

// TriggerPreparationRequest is the setup-owned request for one input-unbound
// trigger ProgramSnapshot.
type TriggerPreparationRequest struct {
	Workflow           workflowsessionRuntime.ArtifactSelection
	InvocationDefaults *workflowsessionRuntime.SessionDefaults
}

// PrepareWorkflow resolves the static plan, acquires current pins, validates
// invocation input, prepares current target bindings, and lowers one immutable
// ProgramSnapshot. It does not mutate Session state.
func (a *Admission) PrepareWorkflow(
	ctx context.Context,
	request PreparationRequest,
) (workflowsessionRuntime.ProgramSnapshot, error) {
	if request.Workflow.RootID == "" ||
		request.Workflow.ArtifactID == "" ||
		!request.Input.Valid() {
		return workflowsessionRuntime.ProgramSnapshot{}, errors.New(
			"invalid workflow preparation request",
		)
	}

	ref := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(request.Workflow.RootID),
		ArtifactID: artifactModel.ArtifactID(request.Workflow.ArtifactID),
	}
	result, err := a.admitRoot(
		ctx,
		ref,
		request.Workflow,
		request.Input,
		true,
		request.InvocationDefaults,
	)
	if err != nil {
		return workflowsessionRuntime.ProgramSnapshot{}, err
	}
	return result.Program, nil
}

// PrepareWorkflowTriggers prepares an input-unbound ProgramSnapshot for
// explicit Runtime trigger registration.
func (a *Admission) PrepareWorkflowTriggers(
	ctx context.Context,
	request TriggerPreparationRequest,
) (workflowsessionRuntime.ProgramSnapshot, error) {
	return a.prepareWorkflowTriggers(
		ctx,
		request.Workflow,
		request.InvocationDefaults,
	)
}

func (a *Admission) AdmitWorkflow(
	ctx context.Context,
	request workflowsessionRuntime.WorkflowAdmissionRequest,
) (workflowsessionRuntime.WorkflowAdmissionResult, error) {
	if request.Workflow.RootID == "" ||
		request.Workflow.ArtifactID == "" ||
		!request.Input.Valid() {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, errors.New(
			"invalid workflow admission request",
		)
	}
	program, err := a.PrepareWorkflow(
		ctx,
		PreparationRequest{
			Workflow: request.Workflow,
			Input:    request.Input,
		},
	)
	return workflowsessionRuntime.WorkflowAdmissionResult{Program: program}, err
}

// VerifyArtifactPin is the setup-owned current Artifact verification boundary
// used by Workflow binder dispatch. Session Runtime receives this only through
// the narrow setup interface and never imports Artifact Store packages.
func (a *Admission) VerifyArtifactPin(
	ctx context.Context,
	pin workflowsessionRuntime.ArtifactPin,
) error {
	return contributionruntime.VerifyArtifactPin(ctx, a.artifacts, pin)
}

// prepareWorkflowTriggers compiles an input-unbound Workflow program for
// Session-owned trigger registration. Trigger occurrence input is bound only
// when a durable occurrence is accepted.
func (a *Admission) prepareWorkflowTriggers(
	ctx context.Context,
	selection workflowsessionRuntime.ArtifactSelection,
	defaults *workflowsessionRuntime.SessionDefaults,
) (workflowsessionRuntime.ProgramSnapshot, error) {
	if selection.RootID == "" || selection.ArtifactID == "" {
		return workflowsessionRuntime.ProgramSnapshot{}, errors.New(
			"invalid workflow trigger registration request",
		)
	}

	ref := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(selection.RootID),
		ArtifactID: artifactModel.ArtifactID(selection.ArtifactID),
	}
	result, err := a.admitRoot(
		ctx,
		ref,
		selection,
		nil,
		false,
		defaults,
	)
	if err != nil {
		return workflowsessionRuntime.ProgramSnapshot{}, err
	}

	program, err := jsonutil.DecodeCanonicalValue[workflowsessionRuntime.WorkflowProgram](result.Program.Payload)
	if err != nil {
		return workflowsessionRuntime.ProgramSnapshot{}, err
	}
	if len(program.Triggers) == 0 {
		return workflowsessionRuntime.ProgramSnapshot{}, errors.New(
			"workflow declares no triggers",
		)
	}
	return result.Program, nil
}

type workflowAdmissionArtifact struct {
	revision         uint64
	definitionDigest cryptoutil.Digest
}

// workflowAdmissionPlan is one setup-owned read projection of a
// planning-owned Workflow closure node. Its Workflow facts are already
// admitted. Setup must not parse or validate source again.
type workflowAdmissionPlan struct {
	artifact         artifactModel.ArtifactRef
	revision         uint64
	definitionDigest cryptoutil.Digest
	facts            workflowAPI.WorkflowPlanNode
}

// workflowAdmissionClosure is an immutable request-local lookup index over a
// trusted Workflow plan closure. Setup reads it but does not revalidate source
// grammar, recompute composition, or resolve nested Workflow plans.
type workflowAdmissionClosure struct {
	artifacts map[artifactModel.ArtifactRef]workflowAdmissionArtifact
	workflows map[artifactModel.ArtifactRef]workflowAdmissionPlan
}

// workflowAdmissionClosureFromPlan indexes planning-owned closure facts.
//
// "workflow.ResolvePlan" already validates source, consistency, closure
// completeness, ordering, nested Workflow facts, and unsupported direct
// composition rejection. Setup keeps only the structural checks required to avoid silently
// selecting a missing or conflicting closure node.
func workflowAdmissionClosureFromPlan(
	plan workflowAPI.Plan,
) (*workflowAdmissionClosure, workflowAdmissionPlan, error) {
	closure := &workflowAdmissionClosure{
		artifacts: make(
			map[artifactModel.ArtifactRef]workflowAdmissionArtifact,
			len(plan.Closure.Nodes),
		),
		workflows: make(
			map[artifactModel.ArtifactRef]workflowAdmissionPlan,
		),
	}
	var (
		root      workflowAdmissionPlan
		rootFound bool
	)

	for index := range plan.Closure.Nodes {
		node := plan.Closure.Nodes[index]
		if _, duplicate := closure.artifacts[node.Artifact]; duplicate {
			return nil, workflowAdmissionPlan{}, fmt.Errorf(
				"workflow artifact closure repeats artifact %q",
				node.Artifact.ArtifactID,
			)
		}
		closure.artifacts[node.Artifact] = workflowAdmissionArtifact{
			revision:         node.Revision,
			definitionDigest: node.DefinitionDigest,
		}
		if node.Workflow == nil {
			continue
		}

		facts := *node.Workflow
		current := workflowAdmissionPlan{
			artifact:         node.Artifact,
			revision:         node.Revision,
			definitionDigest: node.DefinitionDigest,
			facts:            facts,
		}
		closure.workflows[node.Artifact] = current
		if node.ID == plan.Closure.Root {
			root = current
			rootFound = true
		}
	}

	if !rootFound {
		return nil, workflowAdmissionPlan{}, errors.New(
			"workflow artifact closure root has no typed workflow facts",
		)
	}
	if plan.Workflow != root.artifact ||
		plan.Revision != root.revision ||
		plan.DefinitionDigest != root.definitionDigest {
		return nil, workflowAdmissionPlan{}, errors.New(
			"workflow plan root differs from its static closure root",
		)
	}

	return closure, root, nil
}

func (c *workflowAdmissionClosure) artifact(
	ref artifactModel.ArtifactRef,
) (workflowAdmissionArtifact, bool) {
	if c == nil {
		return workflowAdmissionArtifact{}, false
	}
	value, found := c.artifacts[ref]
	return value, found
}

func (c *workflowAdmissionClosure) workflow(
	ref artifactModel.ArtifactRef,
) (workflowAdmissionPlan, bool) {
	if c == nil {
		return workflowAdmissionPlan{}, false
	}
	value, found := c.workflows[ref]
	return value, found
}

// admitRoot resolves one root Workflow plan, then compiles it from its
// planning-owned closure. Nested Workflows use typed closure facts and never
// call ResolvePlan recursively.
func (a *Admission) admitRoot(
	ctx context.Context,
	ref artifactModel.ArtifactRef,
	selection workflowsessionRuntime.ArtifactSelection,
	input jsonutil.CanonicalValue,
	inputBound bool,
	defaults *workflowsessionRuntime.SessionDefaults,
) (workflowsessionRuntime.WorkflowAdmissionResult, error) {
	plan, err := a.workflows.ResolvePlan(ctx, ref)
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}
	if !plan.CompositionComplete {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, fmt.Errorf(
			"%w: unresolved required workflow capability",
			ErrBindingUnavailable,
		)
	}
	closure, root, err := workflowAdmissionClosureFromPlan(plan)
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}

	return a.admitPlanned(
		ctx,
		root,
		selection,
		input,
		closure,
		inputBound,
		defaults,
		nil,
	)
}

func (a *Admission) admitPlanned(
	ctx context.Context,
	plan workflowAdmissionPlan,
	selection workflowsessionRuntime.ArtifactSelection,
	input jsonutil.CanonicalValue,
	closure *workflowAdmissionClosure,
	inputBound bool,
	defaults *workflowsessionRuntime.SessionDefaults,
	inheritedOwnerModel *workflowsessionRuntime.ArtifactPin,
) (workflowsessionRuntime.WorkflowAdmissionResult, error) {
	if selection.RootID != string(plan.artifact.RootID) ||
		selection.ArtifactID != string(plan.artifact.ArtifactID) {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, errors.New(
			"selected workflow differs from the static artifact closure",
		)
	}
	if selection.ExpectedRevision != 0 &&
		selection.ExpectedRevision != plan.revision {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, errors.New(
			"selected workflow revision changed",
		)
	}
	if selection.ExpectedDigest != "" &&
		selection.ExpectedDigest != string(plan.definitionDigest) {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, errors.New(
			"selected workflow definition changed",
		)
	}

	pin, err := a.pinClosureArtifact(ctx, closure, plan.artifact)
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}

	var program workflowsessionRuntime.WorkflowProgram
	if inputBound {
		program, err = compileWorkflowProgram(
			plan.facts.Document,
			plan.facts.Inventory,
			input,
		)
	} else {
		program, err = compileWorkflowProgramTemplate(
			plan.facts.Document,
			plan.facts.Inventory,
		)
	}
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}

	ownerModel := inheritedOwnerModel
	if ownerModel != nil {
		copyValue := *ownerModel
		ownerModel = &copyValue
	}

	requirements, err := a.prepareRequirements(
		ctx,
		plan,
		closure,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}
	program.Requirements = requirements
	if err := a.bindCallableTargets(
		ctx,
		plan,
		&program,
		closure,
		defaults,
		&ownerModel,
	); err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}

	if err := prepareWorkflowLLMInvocations(
		ctx,
		a.invocations,
		plan.facts.Inventory,
		&program,
	); err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}
	if err := validatePreparedTargetTransport(
		plan.facts.Inventory,
		&program,
	); err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}

	if err := program.Validate(); err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}
	if inputBound {
		if err := program.ValidateInput(); err != nil {
			return workflowsessionRuntime.WorkflowAdmissionResult{}, err
		}
	}

	return workflowsessionRuntime.WorkflowAdmissionResult{
		Program: workflowsessionRuntime.ProgramSnapshot{
			InterpreterID:      InterpreterID,
			InterpreterVersion: InterpreterVersion,
			Artifact:           &pin,
			DefinitionDigest:   pin.Digest,
			Payload:            jsonutil.MustCanonicalValue(program),
		},
	}, nil
}

func (a *Admission) bindCallableTargets(
	ctx context.Context,
	plan workflowAdmissionPlan,
	program *workflowsessionRuntime.WorkflowProgram,
	closure *workflowAdmissionClosure,
	defaults *workflowsessionRuntime.SessionDefaults,
	ownerModel **workflowsessionRuntime.ArtifactPin,
) error {
	if program == nil {
		return errors.New("workflow program is unavailable")
	}

	for _, targetPlan := range plan.facts.Inventory.CallableTargets {
		if _, duplicate := program.Targets[targetPlan.Name]; duplicate {
			return fmt.Errorf(
				"workflow target %q is declared more than once",
				targetPlan.Name,
			)
		}

		bound, err := a.bindTarget(
			ctx,
			plan.facts.Document,
			targetPlan,
			closure,
			defaults,
			ownerModel,
		)
		if err != nil {
			return err
		}
		bound, err = a.prepareBoundTarget(
			ctx,
			targetPlan,
			bound,
		)
		if err != nil {
			return err
		}
		bound.DeclarationPath = targetPlan.Path
		program.Targets[targetPlan.Name] = bound
	}
	return nil
}

// prepareRequirements retains root requirements separately from callable
// targets. A requirement can establish readiness facts but can never be
// selected by Workflow calls or target sets.
func (a *Admission) prepareRequirements(
	ctx context.Context,
	plan workflowAdmissionPlan,
	closure *workflowAdmissionClosure,
) ([]workflowsessionRuntime.WorkflowRequirementFact, error) {
	output := make([]workflowsessionRuntime.WorkflowRequirementFact, 0, len(plan.facts.Inventory.Requirements))
	for _, requirement := range plan.facts.Inventory.Requirements {
		fact, err := a.prepareRequirement(
			ctx,
			requirement,
			closure,
		)
		if err != nil {
			return nil, fmt.Errorf("workflow requirement %q: %w", requirement.Name, err)
		}
		output = append(output, fact)
	}
	return output, nil
}

func (a *Admission) bindTarget(
	ctx context.Context,
	document workflowv1.WorkflowDocument,
	targetPlan workflowAPI.TargetPlan,
	closure *workflowAdmissionClosure,
	defaults *workflowsessionRuntime.SessionDefaults,
	ownerModel **workflowsessionRuntime.ArtifactPin,
) (workflowsessionRuntime.WorkflowTarget, error) {
	target := targetPlan.Target

	switch target.Kind {
	case workflowv1.TargetService:
		value, found := a.bindings.Service(target.Ref)
		if !found {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: service %q",
				ErrBindingUnavailable,
				target.Ref,
			)
		}
		bound := workflowsessionRuntime.WorkflowTarget{
			Kind:           workflowsessionRuntime.WorkflowTargetService,
			ServiceID:      value.ID(),
			BindingVersion: value.Version(),
			Effect:         value.Effect(),
		}
		return finalizeWorkflowTarget(document, target, bound)

	case workflowv1.TargetActivity:
		value, found := a.bindings.Activity(target.Ref)
		if !found {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: activity %q",
				ErrBindingUnavailable,
				target.Ref,
			)
		}
		bound := workflowsessionRuntime.WorkflowTarget{
			Kind:           workflowsessionRuntime.WorkflowTargetActivity,
			ActivityID:     value.ID(),
			BindingVersion: value.Version(),
			Effect:         value.Effect(),
		}
		return finalizeWorkflowTarget(document, target, bound)

	case workflowv1.TargetTool:
		ref, err := requireWorkflowTargetArtifactRef(
			targetPlan,
			"tool target",
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		pin, err := a.pinClosureArtifact(ctx, closure, ref)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		if target.Server != nil {
			if a.mcpTools == nil {
				return workflowsessionRuntime.WorkflowTarget{}, ErrBindingUnavailable
			}
			prepared, prepareErr := a.mcpTools.PrepareWorkflowMCPTool(
				ctx,
				pin,
				target.Ref,
			)
			if prepareErr != nil {
				return workflowsessionRuntime.WorkflowTarget{}, prepareErr
			}
			return finalizeWorkflowTarget(
				document,
				target,
				workflowsessionRuntime.WorkflowTarget{
					Kind: workflowsessionRuntime.WorkflowTargetMCPTool,
					MCP:  &prepared,
					Effect: workflowsessionRuntime.EffectContract{
						Kind: workflowsessionRuntime.EffectKindNonIdempotent,
					},
				},
			)
		}

		providerManaged, inspectErr := a.tools.IsProviderManagedWorkflowTool(
			ctx,
			pin,
		)
		if inspectErr != nil {
			return workflowsessionRuntime.WorkflowTarget{}, inspectErr
		}
		if providerManaged {
			planner, found := a.tools.(ProviderManagedWorkflowToolPlanner)
			if !found {
				return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
					"%w: provider-managed tool target %q has no typed model planner",
					ErrBindingUnavailable,
					target.Ref,
				)
			}
			if ownerModel == nil {
				return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
					"%w: provider-managed tool target %q requires a prepared model selection",
					ErrBindingUnavailable,
					target.Ref,
				)
			}
			if *ownerModel == nil {
				selectedOwner, ownerErr := a.workflowOwnerModel(
					ctx,
					defaults,
				)
				if ownerErr != nil {
					return workflowsessionRuntime.WorkflowTarget{}, ownerErr
				}
				*ownerModel = selectedOwner
			}
			if *ownerModel == nil {
				return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
					"%w: provider-managed tool target %q requires a prepared model selection",
					ErrBindingUnavailable,
					target.Ref,
				)
			}
			choice, prepareErr := planner.PrepareProviderManagedWorkflowTool(ctx, pin)
			if prepareErr != nil {
				return workflowsessionRuntime.WorkflowTarget{}, prepareErr
			}
			return finalizeWorkflowTarget(document, target, workflowsessionRuntime.WorkflowTarget{
				Kind: workflowsessionRuntime.WorkflowTargetProviderTool,
				ProviderTool: &workflowsessionRuntime.ProviderManagedToolTarget{
					OwnerModel: **ownerModel,
					Choice:     choice,
				},
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
			})
		}

		return finalizeWorkflowTarget(
			document,
			target,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetTool,
				Artifact: &pin,
				ToolName: target.Ref,
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindNonIdempotent,
				},
			},
		)

	case workflowv1.TargetWorkflow:
		ref, err := requireWorkflowTargetArtifactRef(
			targetPlan,
			"nested workflow target",
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		nestedPlan, found := closure.workflow(ref)
		if !found {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: nested workflow %q is absent from the static artifact closure",
				ErrBindingUnavailable,
				target.Ref,
			)
		}

		var inheritedOwner *workflowsessionRuntime.ArtifactPin
		if ownerModel != nil && *ownerModel != nil {
			value := **ownerModel
			inheritedOwner = &value
		}
		nested, err := a.admitPlanned(
			ctx,
			nestedPlan,
			workflowSelectionForAdmissionPlan(nestedPlan),
			nil,
			closure,
			false,
			defaults,
			inheritedOwner,
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}

		return finalizeWorkflowTarget(document, target, workflowsessionRuntime.WorkflowTarget{
			Kind:          workflowsessionRuntime.WorkflowTargetWorkflow,
			NestedProgram: &nested.Program,
			Effect: workflowsessionRuntime.EffectContract{
				Kind: workflowsessionRuntime.EffectKindRead,
			},
		})

	case workflowv1.TargetAgent:
		if a.invocations == nil {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: workflow agent target %q requires a typed workflow invocation adapter",
				ErrBindingUnavailable,
				target.Ref,
			)
		}
		pin, err := a.pinInvocationTarget(ctx, targetPlan, closure)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		if err := a.invocations.AdmitWorkflowAgentTarget(ctx, pin); err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: workflow agent target %q: %w",
				ErrBindingUnavailable,
				target.Ref,
				err,
			)
		}
		return finalizeWorkflowTarget(document, target, workflowsessionRuntime.WorkflowTarget{
			Kind:     workflowsessionRuntime.WorkflowTargetAgent,
			Artifact: &pin,
			Effect: workflowsessionRuntime.EffectContract{
				Kind: workflowsessionRuntime.EffectKindRead,
			},
			DeclarationPath: targetPlan.Path,
		})

	case workflowv1.TargetModel:
		if a.invocations == nil {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: workflow model target %q requires a typed workflow invocation adapter",
				ErrBindingUnavailable,
				target.Ref,
			)
		}
		pin, err := a.pinInvocationTarget(ctx, targetPlan, closure)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		if err := a.invocations.AdmitWorkflowModelTarget(ctx, pin); err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
				"%w: workflow model target %q: %w",
				ErrBindingUnavailable,
				target.Ref,
				err,
			)
		}
		return finalizeWorkflowTarget(document, target, workflowsessionRuntime.WorkflowTarget{
			Kind:     workflowsessionRuntime.WorkflowTargetModel,
			Artifact: &pin,
			Effect: workflowsessionRuntime.EffectContract{
				Kind: workflowsessionRuntime.EffectKindRead,
			},
			DeclarationPath: targetPlan.Path,
		},
		)

	default:
		return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
			"unsupported workflow target kind %q",
			target.Kind,
		)
	}
}

func (a *Admission) pinInvocationTarget(
	ctx context.Context,
	target workflowAPI.TargetPlan,
	closure *workflowAdmissionClosure,
) (workflowsessionRuntime.ArtifactPin, error) {
	ref, err := requireWorkflowTargetArtifactRef(
		target,
		"workflow invocation target",
	)
	if err != nil {
		return workflowsessionRuntime.ArtifactPin{}, err
	}
	return a.pinClosureArtifact(ctx, closure, ref)
}

func workflowSelectionForAdmissionPlan(
	plan workflowAdmissionPlan,
) workflowsessionRuntime.ArtifactSelection {
	return workflowsessionRuntime.ArtifactSelection{
		RootID:           string(plan.artifact.RootID),
		ArtifactID:       string(plan.artifact.ArtifactID),
		ExpectedRevision: plan.revision,
		ExpectedDigest:   string(plan.definitionDigest),
	}
}

func requireWorkflowTargetArtifactRef(
	value workflowAPI.TargetPlan,
	targetLabel string,
) (artifactModel.ArtifactRef, error) {
	if ref, found := workflowTargetArtifactRef(value); found {
		return ref, nil
	}

	if value.Resolution != nil &&
		value.Resolution.Status == composition.ResolutionAvailable {
		return artifactModel.ArtifactRef{}, fmt.Errorf(
			"%w: %s %q has a non-artifact composition result; workflow direct capabilities are unsupported",
			ErrBindingUnavailable,
			targetLabel,
			value.Name,
		)
	}

	return artifactModel.ArtifactRef{}, fmt.Errorf(
		"%w: %s %q has no resolved source-backed artifact",
		ErrBindingUnavailable,
		targetLabel,
		value.Name,
	)
}

func workflowTargetArtifactRef(
	value workflowAPI.TargetPlan,
) (artifactModel.ArtifactRef, bool) {
	if !value.UsesComposition ||
		value.Resolution == nil ||
		value.Resolution.Status != composition.ResolutionAvailable ||
		value.Resolution.ResolvedArtifactRef == nil {
		return artifactModel.ArtifactRef{}, false
	}
	return *value.Resolution.ResolvedArtifactRef, true
}

func finalizeWorkflowTarget(
	document workflowv1.WorkflowDocument,
	source workflowv1.Target,
	target workflowsessionRuntime.WorkflowTarget,
) (workflowsessionRuntime.WorkflowTarget, error) {
	contract, err := compileWorkflowCallableInterface(
		document,
		source.Interface,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowTarget{}, err
	}
	target.Contract = contract
	target.DeclarationPath = ""

	if source.Interface != nil &&
		source.Interface.Effect != nil &&
		(source.Interface.Effect.Kind == string(workflowsessionRuntime.EffectKindKeyed) ||
			source.Interface.Effect.Keyed) {
		target.KeyedCapable = true
	}

	if source.Interface != nil && source.Interface.Effect != nil {
		requested, err := compileWorkflowEffect(source.Interface.Effect)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
		if target.Effect.Kind != "" && target.Effect.Kind != requested.Kind {
			// A declaration can impose a more restrictive retry classification,
			// but cannot assert safety that the current binding does not supply.
			stricter := requested.Kind == workflowsessionRuntime.EffectKindNonIdempotent ||
				(target.Effect.Kind == workflowsessionRuntime.EffectKindRead &&
					requested.Kind == workflowsessionRuntime.EffectKindIdempotent)
			if !stricter {
				return workflowsessionRuntime.WorkflowTarget{}, fmt.Errorf(
					"%w: declared effect %q exceeds binding guarantee %q",
					ErrBindingUnavailable,
					requested.Kind,
					target.Effect.Kind,
				)
			}
		}
		target.Effect = requested
		if target.KeyedCapable {
			target.Effect.Kind = workflowsessionRuntime.EffectKindNonIdempotent
			target.Effect.IdempotencyKey = ""
			target.Effect.KeyedNative = false
		}
	}

	if target.Effect.Kind == "" {
		var sourceEffect *workflowv1.EffectContract
		if source.Interface != nil {
			sourceEffect = source.Interface.Effect
		}
		target.Effect, err = compileWorkflowEffect(sourceEffect)
		if err != nil {
			return workflowsessionRuntime.WorkflowTarget{}, err
		}
	}
	if target.KeyedCapable {
		target.Effect.Kind = workflowsessionRuntime.EffectKindNonIdempotent
		target.Effect.IdempotencyKey = ""
		target.Effect.KeyedNative = false
	}
	return target, nil
}

func (a *Admission) pinClosureArtifact(
	ctx context.Context,
	closure *workflowAdmissionClosure,
	ref artifactModel.ArtifactRef,
) (workflowsessionRuntime.ArtifactPin, error) {
	expected, found := closure.artifact(ref)
	if !found {
		return workflowsessionRuntime.ArtifactPin{}, fmt.Errorf(
			"%w: artifact %q is absent from the static workflow closure",
			ErrBindingUnavailable,
			ref.ArtifactID,
		)
	}

	pin, err := a.pinArtifact(ctx, ref)
	if err != nil {
		return workflowsessionRuntime.ArtifactPin{}, err
	}
	if pin.Revision != expected.revision ||
		pin.Digest != string(expected.definitionDigest) {
		return workflowsessionRuntime.ArtifactPin{}, errors.New(
			"workflow artifact closure changed since planning",
		)
	}
	return pin, nil
}

func (a *Admission) pinArtifact(
	ctx context.Context,
	ref artifactModel.ArtifactRef,
) (workflowsessionRuntime.ArtifactPin, error) {
	return contributionruntime.PinArtifactRef(ctx, a.artifacts, ref)
}
