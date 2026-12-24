// Package workflowruntime compiles planning-owned Workflow Artifact closures
// into runtime-neutral Session WorkflowProgram snapshots. It does not
// execute Workflow behavior.
package workflowruntime

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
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
)

var (
	ErrBindingUnavailable    = errors.New("workflow target binding is unavailable")
	ErrAgentModelUnavailable = errors.New("workflow agent has no effective Model")
)

// WorkflowToolPreparer captures the immutable Base Tool binding for a direct
// Workflow Tool target. It also identifies provider-managed SDK Tools, which
// must remain part of a typed Base Turn model invocation.
type WorkflowToolPreparer interface {
	IsProviderManagedTool(
		ctx context.Context,
		pin basesession.ArtifactPin,
	) (bool, error)
	PrepareDirectTool(
		ctx context.Context,
		pin basesession.ArtifactPin,
	) (basesession.PreparedDirectTool, error)
}

// WorkflowMCPToolPreparer owns setup-time MCP Tool discovery and readiness
// preparation. It returns semantic facts only and never exposes a client or
// private connection handle to Workflow Runtime.
type WorkflowMCPToolPreparer interface {
	PrepareDirectMCPTool(
		ctx context.Context,
		server basesession.ArtifactPin,
		toolName string,
	) (basesession.PreparedDirectTool, error)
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

func (v WorkflowInvocationTargetCapabilities) Validate() error {
	if len(v.Modes) == 0 {
		return errors.New("workflow target transport has no supported mode")
	}

	seen := make(
		map[workflowsessionRuntime.WorkflowCallMode]struct{},
		len(v.Modes),
	)
	for _, mode := range v.Modes {
		switch mode {
		case workflowsessionRuntime.WorkflowCallModeInvoke,
			workflowsessionRuntime.WorkflowCallModeStart,
			workflowsessionRuntime.WorkflowCallModeHandoff:
		default:
			return errors.New("workflow target transport mode is invalid")
		}
		if _, duplicate := seen[mode]; duplicate {
			return errors.New("workflow target transport mode is duplicated")
		}
		seen[mode] = struct{}{}
	}
	return nil
}

func (v WorkflowInvocationTargetCapabilities) SupportsMode(
	mode workflowsessionRuntime.WorkflowCallMode,
) bool {
	return slices.Contains(v.Modes, mode)
}

// WorkflowInvocationTargetAdapter verifies a current Model or Agent target
// through existing domain APIs. Domain APIs remain independent of Workflow.
type WorkflowInvocationTargetAdapter interface {
	AdmitWorkflowModelTarget(
		ctx context.Context,
		pin basesession.ArtifactPin,
	) error
	AdmitWorkflowAgentTarget(
		ctx context.Context,
		pin basesession.ArtifactPin,
	) error
	ModelInvocationCapabilities() WorkflowInvocationTargetCapabilities
	AgentInvocationCapabilities() WorkflowInvocationTargetCapabilities
	ResolveWorkflowAgentOwnerModel(
		ctx context.Context,
		agent basesession.ArtifactPin,
	) (basesession.ArtifactPin, error)
}

type WorkflowCallInvocationTargetAdapter interface {
	PrepareWorkflowModelCallInvocation(
		ctx context.Context,
		model basesession.ArtifactPin,
		defaults basesession.InvocationDefaults,
	) (basesession.PreparedContributionPlan, error)
	PrepareWorkflowAgentCallInvocation(
		ctx context.Context,
		agent basesession.ArtifactPin,
		defaults basesession.InvocationDefaults,
	) (basesession.PreparedContributionPlan, error)
}

// WorkflowAgentFallbackCallInvocationTargetAdapter extends the normal Agent
// preparation boundary. It applies the application Model fallback only when
// the explicit invocation and selected Agent contribute no effective Model.
type WorkflowAgentFallbackCallInvocationTargetAdapter interface {
	PrepareWorkflowAgentCallInvocationWithFallback(
		ctx context.Context,
		agent basesession.ArtifactPin,
		defaults basesession.InvocationDefaults,
		fallback basesession.ArtifactSelection,
	) (basesession.PreparedContributionPlan, error)
}

// ApplicationDefaultModelResolver supplies the configured application default
// Model selection. It does not expose credentials, Providers, or runtime
// configuration.
type ApplicationDefaultModelResolver interface {
	ResolveApplicationDefaultModel() (*basesession.ArtifactSelection, error)
}

type Admission struct {
	workflows            *workflowAPI.Service
	artifacts            artifact.API
	tools                WorkflowToolPreparer
	mcpTools             WorkflowMCPToolPreparer
	invocations          WorkflowInvocationTargetAdapter
	defaultModelResolver ApplicationDefaultModelResolver
}

func NewAdmission(
	workflows *workflowAPI.Service,
	artifacts artifact.API,
	tools WorkflowToolPreparer,
	mcpTools WorkflowMCPToolPreparer,
	invocationAdapters ...WorkflowInvocationTargetAdapter,
) (*Admission, error) {
	if workflows == nil ||
		artifacts == nil {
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
	}
	return &Admission{
		workflows:   workflows,
		artifacts:   artifacts,
		tools:       tools,
		mcpTools:    mcpTools,
		invocations: invocations,
	}, nil
}

// SetApplicationDefaultModelResolver is startup-only composition. The
// resolver remains outside Workflow Runtime and is consulted only while
// admission prepares a Model-bearing invocation.
func (a *Admission) SetApplicationDefaultModelResolver(
	resolver ApplicationDefaultModelResolver,
) {
	if a != nil {
		a.defaultModelResolver = resolver
	}
}

// PreparationRequest is the setup-owned request for one input-bound Workflow
// ProgramSnapshot. Session Runtime never receives this selection request.
type PreparationRequest struct {
	Workflow             basesession.ArtifactSelection
	Input                jsonutil.CanonicalValue
	Bindings             map[string]basesession.ArtifactSelection
	Interaction          *workflowsessionRuntime.WorkflowInteraction
	InvocationDefaults   *basesession.InvocationDefaults
	TurnLimits           *basesession.TurnLimits
	DestinationOverrides []workflowsessionRuntime.WorkflowDestinationOverride
	AttachmentInputs     []workflowsessionRuntime.WorkflowAttachmentInput
}

type PreparedWorkflow struct {
	Program     workflowsessionRuntime.ProgramSnapshot
	BindingPins map[string]basesession.ArtifactPin
}

// TriggerPreparationRequest is the setup-owned request for one input-unbound
// trigger ProgramSnapshot.
type TriggerPreparationRequest struct {
	Workflow           basesession.ArtifactSelection
	Bindings           map[string]basesession.ArtifactSelection
	InvocationDefaults *basesession.InvocationDefaults
	TurnLimits         *basesession.TurnLimits
}

// PrepareWorkflow resolves the static plan, acquires current pins, validates
// invocation input, prepares current target bindings, and lowers one immutable
// ProgramSnapshot. It does not mutate Session state.
func (a *Admission) PrepareWorkflow(
	ctx context.Context,
	request PreparationRequest,
) (workflowsessionRuntime.ProgramSnapshot, error) {
	prepared, err := a.PrepareWorkflowWithCapture(ctx, request)
	if err != nil {
		return workflowsessionRuntime.ProgramSnapshot{}, err
	}
	return prepared.Program, nil
}

func (a *Admission) PrepareWorkflowWithCapture(
	ctx context.Context,
	request PreparationRequest,
) (PreparedWorkflow, error) {
	if request.Workflow.RootID == "" ||
		request.Workflow.ArtifactID == "" ||
		!request.Input.Valid() {
		return PreparedWorkflow{}, errors.New(
			"invalid workflow preparation request",
		)
	}
	if err := basesession.ValidateTurnLimits(request.TurnLimits); err != nil {
		return PreparedWorkflow{}, err
	}
	callOverrides, err := workflowCallDestinationOverrides(
		request.DestinationOverrides,
	)
	if err != nil {
		return PreparedWorkflow{}, err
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
		request.Bindings,
		request.Interaction,
		nil,
		callOverrides,
		request.AttachmentInputs,
		true,
	)
	if err != nil {
		return PreparedWorkflow{}, err
	}
	if err := workflowsessionRuntime.ApplyProgramTurnLimits(&result.Program, request.TurnLimits); err != nil {
		return PreparedWorkflow{}, err
	}
	return PreparedWorkflow{
		Program:     result.Program,
		BindingPins: cloneWorkflowBindingPins(result.BindingPins),
	}, nil
}

func cloneWorkflowBindingPins(
	values map[string]basesession.ArtifactPin,
) map[string]basesession.ArtifactPin {
	if len(values) == 0 {
		return nil
	}
	output := make(map[string]basesession.ArtifactPin, len(values))
	maps.Copy(output, values)
	return output
}

// PrepareWorkflowTriggers prepares an input-unbound ProgramSnapshot for
// explicit Runtime trigger registration.
func (a *Admission) PrepareWorkflowTriggers(
	ctx context.Context,
	request TriggerPreparationRequest,
) (workflowsessionRuntime.ProgramSnapshot, error) {
	selection := request.Workflow
	bindings := request.Bindings
	defaults := request.InvocationDefaults

	if selection.RootID == "" || selection.ArtifactID == "" {
		return workflowsessionRuntime.ProgramSnapshot{}, errors.New(
			"invalid workflow trigger registration request",
		)
	}
	if err := basesession.ValidateTurnLimits(request.TurnLimits); err != nil {
		return workflowsessionRuntime.ProgramSnapshot{}, err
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
		bindings,
		nil,
		nil, nil, nil, true,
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
	if err := workflowsessionRuntime.ApplyProgramTurnLimits(
		&result.Program,
		request.TurnLimits,
	); err != nil {
		return workflowsessionRuntime.ProgramSnapshot{}, err
	}
	return result.Program, nil
}

// PrepareWorkflowTemplate validates a selected Workflow without binding one
// submission input. Session creation and selection use this boundary.
func (a *Admission) PrepareWorkflowTemplate(
	ctx context.Context,
	selection basesession.ArtifactSelection,
	bindings map[string]basesession.ArtifactSelection,
	defaults *basesession.InvocationDefaults,
) (workflowsessionRuntime.ProgramSnapshot, error) {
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
		bindings,
		nil,
		nil, nil,
		nil,
		false,
	)

	return result.Program, err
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
			Workflow:   request.Workflow,
			Input:      request.Input,
			TurnLimits: request.TurnLimits,
		},
	)
	return workflowsessionRuntime.WorkflowAdmissionResult{Program: program}, err
}

// VerifyArtifactPin is the setup-owned current Artifact verification boundary
// used by Workflow binder dispatch. Session Runtime receives this only through
// the narrow setup interface and never imports Artifact Store packages.
func (a *Admission) VerifyArtifactPin(
	ctx context.Context,
	pin basesession.ArtifactPin,
) error {
	return contributionruntime.VerifyArtifactPin(ctx, a.artifacts, pin)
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

func (a *Admission) applicationDefaultModel(
	ctx context.Context,
) (*basesession.ArtifactSelection, error) {
	if a == nil || a.defaultModelResolver == nil {
		return nil, nil
	}
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
	}

	selection, err := a.defaultModelResolver.ResolveApplicationDefaultModel()
	if err != nil {
		return nil, err
	}
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
	}
	if selection == nil {
		return nil, nil
	}
	if err := basesession.ValidateArtifactSelection(*selection); err != nil {
		return nil, err
	}
	value := *selection
	return &value, nil
}

// admitRoot resolves one root Workflow plan, then compiles it from its
// planning-owned closure. Nested Workflows use typed closure facts and never
// call ResolvePlan recursively.
func (a *Admission) admitRoot(
	ctx context.Context,
	ref artifactModel.ArtifactRef,
	selection basesession.ArtifactSelection,
	input jsonutil.CanonicalValue,
	inputBound bool,
	defaults *basesession.InvocationDefaults,
	bindings map[string]basesession.ArtifactSelection,
	interaction *workflowsessionRuntime.WorkflowInteraction,
	inheritedOwnerModel *basesession.ArtifactPin,
	destinationOverrides map[string]workflowsessionRuntime.WorkflowDestinationOverride,
	attachmentInputs []workflowsessionRuntime.WorkflowAttachmentInput,
	prepareInvocationTemplates bool,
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
	a.setDefaultMCPContributionPreparer()

	return a.admitPlanned(
		ctx,
		root,
		selection,
		input,
		closure,
		inputBound,
		defaults,
		bindings,
		interaction,
		inheritedOwnerModel,
		destinationOverrides,
		attachmentInputs,
		prepareInvocationTemplates,
	)
}

func (a *Admission) admitPlanned(
	ctx context.Context,
	plan workflowAdmissionPlan,
	selection basesession.ArtifactSelection,
	input jsonutil.CanonicalValue,
	closure *workflowAdmissionClosure,
	inputBound bool,
	defaults *basesession.InvocationDefaults,
	bindings map[string]basesession.ArtifactSelection,
	interaction *workflowsessionRuntime.WorkflowInteraction,
	inheritedOwnerModel *basesession.ArtifactPin,
	destinationOverrides map[string]workflowsessionRuntime.WorkflowDestinationOverride,
	attachmentInputs []workflowsessionRuntime.WorkflowAttachmentInput,
	prepareInvocationTemplates bool,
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
	if err := bindWorkflowAttachmentInputs(&program, attachmentInputs); err != nil {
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
	targetTransports, bindingPins, err := a.bindCallableTargets(
		ctx,
		plan,
		&program,
		closure,
		defaults,
		&ownerModel,
		bindings,
		prepareInvocationTemplates,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}
	if err := a.applyDestinationOverrides(
		ctx,
		plan,
		plan.facts.Document,
		&program,
		closure,
		defaults,
		&ownerModel,
		destinationOverrides,
		targetTransports,
	); err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}

	if inputBound || prepareInvocationTemplates {
		if err := a.prepareWorkflowLLMInvocations(
			ctx,
			defaults,
			plan.facts.Inventory,
			&program,
			destinationOverrides,
		); err != nil {
			return workflowsessionRuntime.WorkflowAdmissionResult{}, err
		}
	}
	if err := validatePreparedTargetTransport(
		plan.facts.Inventory,
		&program,
		targetTransports,
	); err != nil {
		return workflowsessionRuntime.WorkflowAdmissionResult{}, err
	}

	if interaction != nil {
		if err := interaction.Validate(); err != nil {
			return workflowsessionRuntime.WorkflowAdmissionResult{}, err
		}
		program.Scope.Interaction = interaction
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
		BindingPins: bindingPins,
	}, nil
}

func (a *Admission) bindCallableTargets(
	ctx context.Context,
	plan workflowAdmissionPlan,
	program *workflowsessionRuntime.WorkflowProgram,
	closure *workflowAdmissionClosure,
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
	bindings map[string]basesession.ArtifactSelection,
	prepareInvocationTemplates bool,
) (
	targetTransports map[string]WorkflowInvocationTargetCapabilities,
	bindingPins map[string]basesession.ArtifactPin,
	err error,
) {
	if program == nil {
		return nil, nil, errors.New("workflow program is unavailable")
	}

	transports := make(
		map[string]WorkflowInvocationTargetCapabilities,
		len(plan.facts.Inventory.CallableTargets),
	)
	bindingPins = make(map[string]basesession.ArtifactPin)
	if err := validateWorkflowBindingSelections(
		plan.facts.Document,
		bindings,
	); err != nil {
		return nil, nil, err
	}
	bindingPlans := workflowBindingPlanIndex(
		plan.facts.Inventory.Bindings,
	)
	for _, targetPlan := range plan.facts.Inventory.CallableTargets {
		if _, duplicate := program.Targets[targetPlan.Name]; duplicate {
			return nil, nil, fmt.Errorf(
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
			bindings,
			bindingPlans,
			prepareInvocationTemplates,
		)
		if err != nil {
			return nil, nil, err
		}
		bound, transport, err := a.prepareBoundTarget(
			ctx,
			targetPlan,
			bound,
		)
		if err != nil {
			return nil, nil, err
		}
		if bindingName := targetPlan.Target.Binding; bindingName != "" {
			pin, found := workflowTargetBindingPin(bound)
			if !found {
				return nil, nil, fmt.Errorf(
					"workflow binding %q has no captured artifact pin",
					bindingName,
				)
			}
			if existing, duplicate := bindingPins[bindingName]; duplicate &&
				existing != pin {
				return nil, nil, fmt.Errorf(
					"workflow binding %q resolved to conflicting artifact pins",
					bindingName,
				)
			}
			bindingPins[bindingName] = pin
		}
		bound.DeclarationPath = targetPlan.Path
		program.Targets[targetPlan.Name] = bound
		transports[targetPlan.Name] = transport
	}
	return transports, bindingPins, nil
}

func workflowTargetBindingPin(
	target workflowsessionRuntime.WorkflowTarget,
) (basesession.ArtifactPin, bool) {
	switch {
	case target.Artifact != nil:
		return *target.Artifact, true
	case target.ProviderTool != nil:
		return target.ProviderTool.Artifact, true
	case target.NestedProgram != nil && target.NestedProgram.Artifact != nil:
		return *target.NestedProgram.Artifact, true
	default:
		return basesession.ArtifactPin{}, false
	}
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
	defaults *basesession.InvocationDefaults,
	ownerModel **basesession.ArtifactPin,
	bindings map[string]basesession.ArtifactSelection,
	bindingPlans map[string]workflowAPI.BindingPlan,
	prepareInvocationTemplates bool,
) (workflowsessionRuntime.WorkflowTarget, error) {
	target := targetPlan.Target

	if target.Binding != "" {
		return a.bindInvocationBinding(
			ctx,
			document,
			targetPlan,
			closure,
			defaults,
			ownerModel,
			bindings,
			bindingPlans,
			prepareInvocationTemplates,
		)
	}

	switch target.Kind {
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
			tool, prepareErr := a.mcpTools.PrepareDirectMCPTool(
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
					Kind:     workflowsessionRuntime.WorkflowTargetMCPTool,
					Artifact: &pin,
					Tool:     &tool,
					Effect: workflowsessionRuntime.EffectContract{
						Kind: workflowsessionRuntime.EffectKindNonIdempotent,
					},
				},
			)
		}

		providerManaged, inspectErr := a.tools.IsProviderManagedTool(
			ctx,
			pin,
		)
		if inspectErr != nil {
			return workflowsessionRuntime.WorkflowTarget{}, inspectErr
		}
		if providerManaged {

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
			return finalizeWorkflowTarget(document, target, workflowsessionRuntime.WorkflowTarget{
				Kind: workflowsessionRuntime.WorkflowTargetProviderTool,
				ProviderTool: &workflowsessionRuntime.ProviderManagedToolTarget{
					OwnerModel: **ownerModel,
					Artifact:   pin,
				},
				Effect: workflowsessionRuntime.EffectContract{
					Kind: workflowsessionRuntime.EffectKindRead,
				},
			})
		}

		tool, prepareErr := a.tools.PrepareDirectTool(ctx, pin)
		if prepareErr != nil {
			return workflowsessionRuntime.WorkflowTarget{}, prepareErr
		}
		return finalizeWorkflowTarget(
			document,
			target,
			workflowsessionRuntime.WorkflowTarget{
				Kind:     workflowsessionRuntime.WorkflowTargetTool,
				Artifact: &pin,
				Tool:     &tool,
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

		var inheritedOwner *basesession.ArtifactPin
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
			nil,
			nil,
			inheritedOwner,
			nil,
			nil,
			prepareInvocationTemplates,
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
) (basesession.ArtifactPin, error) {
	ref, err := requireWorkflowTargetArtifactRef(
		target,
		"workflow invocation target",
	)
	if err != nil {
		return basesession.ArtifactPin{}, err
	}
	return a.pinClosureArtifact(ctx, closure, ref)
}

func workflowSelectionForAdmissionPlan(
	plan workflowAdmissionPlan,
) basesession.ArtifactSelection {
	return basesession.ArtifactSelection{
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
) (basesession.ArtifactPin, error) {
	expected, found := closure.artifact(ref)
	if !found {
		return basesession.ArtifactPin{}, fmt.Errorf(
			"%w: artifact %q is absent from the static workflow closure",
			ErrBindingUnavailable,
			ref.ArtifactID,
		)
	}

	pin, err := a.pinArtifact(ctx, ref)
	if err != nil {
		return basesession.ArtifactPin{}, err
	}
	if pin.Revision != expected.revision ||
		pin.Digest != string(expected.definitionDigest) {
		return basesession.ArtifactPin{}, errors.New(
			"workflow artifact closure changed since planning",
		)
	}
	return pin, nil
}

func (a *Admission) pinArtifact(
	ctx context.Context,
	ref artifactModel.ArtifactRef,
) (basesession.ArtifactPin, error) {
	return contributionruntime.PinArtifactRef(ctx, a.artifacts, ref)
}

func (a *Admission) setDefaultMCPContributionPreparer() {
	adapter, found := a.invocations.(*ModelAgentInvocationAdapter)
	if !found || adapter == nil {
		return
	}
	preparer, found := a.mcpTools.(contributionruntime.MCPContributionPreparer)
	if !found || preparer == nil {
		return
	}
	adapter.setDefaultMCPPreparer(preparer)
}
