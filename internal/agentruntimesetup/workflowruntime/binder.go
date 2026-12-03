package workflowruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workbinding"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// NewInterpreter returns the runtime-owned interpreter. Workflow Artifact
// admission remains in this package, but execution semantics live in
// agentruntime-go/sessionv3 and do not import Artifact contracts.
func NewInterpreter() (*workflowsessionRuntime.WorkflowInterpreter, error) {
	return workflowsessionRuntime.NewWorkflowInterpreter()
}

// Binder composes the existing provider and Tool binder with Workflow-local
// deterministic execution plus registered Service and Activity bindings. All
// private binding values stay in BoundWork and are never checkpointed.
type Binder struct {
	Base     workflowsessionRuntime.WorkBinder
	Bindings *BindingRegistry
}

type boundExternal struct {
	binding workbinding.Binding
	private any
}

func NewBinder(
	base workflowsessionRuntime.WorkBinder,
	bindings *BindingRegistry,
) (*Binder, error) {
	if base == nil || bindings == nil {
		return nil, errors.New("workflow binder dependencies are incomplete")
	}
	return &Binder{Base: base, Bindings: bindings}, nil
}

func (b *Binder) BindWork(
	ctx context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	switch request.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeService:
		return b.bindService(ctx, request)
	case workflowsessionRuntime.WorkItemTypeActivity:
		return b.bindActivity(ctx, request)
	default:
		return b.Base.BindWork(ctx, request)
	}
}

func (b *Binder) ExecuteWork(
	ctx context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
	bound workflowsessionRuntime.BoundWork,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	switch value := bound.Private.(type) {
	case boundExternal:
		domainRequest, err := externalWorkRequest(
			request,
		)
		if err != nil {
			return workflowsessionRuntime.WorkExecutionResult{}, err
		}
		return value.binding.Execute(ctx, domainRequest, value.private)
	default:
		return b.Base.ExecuteWork(ctx, request, bound)
	}
}

func (b *Binder) ResolveWait(
	ctx context.Context,
	request workflowsessionRuntime.WaitResolutionRequest,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	switch value := request.Private.(type) {
	case boundExternal:
		domainRequest, err := externalWaitRequest(request)
		if err != nil {
			return workflowsessionRuntime.WaitResolutionResult{}, err
		}
		result, err := value.binding.ResolveWait(
			ctx,
			domainRequest,
			value.private,
		)
		if err != nil {
			return workflowsessionRuntime.WaitResolutionResult{}, err
		}
		return wrapExternalWaitResolution(
			request.WorkItem,
			value,
			result,
		)
	default:
		return b.Base.ResolveWait(ctx, request)
	}
}

func (b *Binder) CloseExecutionBinding(ctx context.Context, executionID workflowsessionRuntime.ExecutionID) error {
	if closer, ok := b.Base.(workflowsessionRuntime.ExecutionBindingCloser); ok {
		return closer.CloseExecutionBinding(ctx, executionID)
	}
	return nil
}

func (b *Binder) CloseProgramFrameBinding(
	ctx context.Context,
	executionID workflowsessionRuntime.ExecutionID,
	frameID workflowsessionRuntime.ProgramFrameID,
) error {
	if closer, ok := b.Base.(workflowsessionRuntime.ProgramFrameBindingCloser); ok {
		return closer.CloseProgramFrameBinding(ctx, executionID, frameID)
	}
	return nil
}

// PrepareUserMessageSkillTemplate forwards the optional Session capability to
// the composed base binder. Workflow composition does not own Skill rendering.
func (b *Binder) PrepareUserMessageSkillTemplate(
	ctx context.Context,
	request workflowsessionRuntime.UserMessageSkillTemplatePreparationRequest,
) (workflowsessionRuntime.UserMessageSkillTemplateResult, error) {
	if b == nil || b.Base == nil {
		return workflowsessionRuntime.UserMessageSkillTemplateResult{}, errors.New(
			"session v3 skill template runtime is unavailable",
		)
	}
	preparer, found := b.Base.(workflowsessionRuntime.UserMessageSkillTemplatePreparer)
	if !found || preparer == nil {
		return workflowsessionRuntime.UserMessageSkillTemplateResult{}, errors.New(
			"session v3 skill template runtime is unavailable",
		)
	}
	return preparer.PrepareUserMessageSkillTemplate(ctx, request)
}

// PreviewInstructionSkill forwards the optional read-only Skill capability to
// the composed base binder. Workflow composition does not render instructions.
func (b *Binder) PreviewInstructionSkill(
	ctx context.Context,
	request workflowsessionRuntime.InstructionSkillPreviewRequest,
) (workflowsessionRuntime.InstructionSkillPreviewResult, error) {
	if b == nil || b.Base == nil {
		return workflowsessionRuntime.InstructionSkillPreviewResult{}, errors.New(
			"session v3 instruction skill preview is unavailable",
		)
	}
	previewer, found := b.Base.(workflowsessionRuntime.InstructionSkillPreviewer)
	if !found || previewer == nil {
		return workflowsessionRuntime.InstructionSkillPreviewResult{}, errors.New(
			"session v3 instruction skill preview is unavailable",
		)
	}
	return previewer.PreviewInstructionSkill(ctx, request)
}

func (b *Binder) PrepareAppTool(
	ctx context.Context,
	request workflowsessionRuntime.AppToolPreparationRequest,
) (workflowsessionRuntime.ToolCall, error) {
	executor, found := b.Base.(workflowsessionRuntime.AppExecutor)
	if !found || executor == nil {
		return workflowsessionRuntime.ToolCall{}, errors.New(
			"session v3 app runtime is unavailable",
		)
	}
	return executor.PrepareAppTool(ctx, request)
}

func (b *Binder) ReadAppResource(
	ctx context.Context,
	request workflowsessionRuntime.AppResourceReadRequest,
) (workflowsessionRuntime.AppResourceReadResult, error) {
	executor, found := b.Base.(workflowsessionRuntime.AppExecutor)
	if !found || executor == nil {
		return workflowsessionRuntime.AppResourceReadResult{}, errors.New(
			"session v3 app runtime is unavailable",
		)
	}
	return executor.ReadAppResource(ctx, request)
}

func (b *Binder) ValidateAppContext(
	ctx context.Context,
	request workflowsessionRuntime.AppContextStagingRequest,
) (basesession.AppContextUpdate, error) {
	executor, found := b.Base.(workflowsessionRuntime.AppExecutor)
	if !found || executor == nil {
		return basesession.AppContextUpdate{}, errors.New(
			"session v3 app runtime is unavailable",
		)
	}
	return executor.ValidateAppContext(ctx, request)
}

func (b *Binder) ValidatePortPlans(
	ctx context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) error {
	switch request.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeService,
		workflowsessionRuntime.WorkItemTypeActivity:
		return b.validateExternalPortPlans(request)
	default:
	}
	if len(request.WorkItem.Ports) == 0 {
		return nil
	}
	validator, found := b.Base.(workflowsessionRuntime.PortPlanValidator)
	if !found {
		return errors.New(
			"port adapter is unavailable for the selected workflow target",
		)
	}
	return validator.ValidatePortPlans(ctx, request)
}

func (b *Binder) bindService(
	ctx context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	payload := request.WorkItem.Input.Service
	if payload == nil {
		return workflowsessionRuntime.BindResult{}, errors.New("service work item payload is missing")
	}
	binding, found := b.Bindings.Service(payload.ServiceID)
	if !found || binding.Version() != payload.BindingVersion {
		return workflowsessionRuntime.BindResult{}, fmt.Errorf(
			"%w: service %q version %q",
			ErrBindingUnavailable,
			payload.ServiceID,
			payload.BindingVersion,
		)
	}
	return bindExternal(ctx, binding, payload.BindingVersion, request)
}

func (b *Binder) bindActivity(
	ctx context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	payload := request.WorkItem.Input.Activity
	if payload == nil {
		return workflowsessionRuntime.BindResult{}, errors.New("activity work item payload is missing")
	}
	binding, found := b.Bindings.Activity(payload.ActivityID)
	if !found || binding.Version() != payload.BindingVersion {
		return workflowsessionRuntime.BindResult{}, fmt.Errorf(
			"%w: activity %q version %q",
			ErrBindingUnavailable,
			payload.ActivityID,
			payload.BindingVersion,
		)
	}
	return bindExternal(ctx, binding, payload.BindingVersion, request)
}

func bindExternal(
	ctx context.Context,
	binding workbinding.Binding,
	version string,
	request workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	if binding == nil || binding.Version() != version {
		return workflowsessionRuntime.BindResult{}, fmt.Errorf(
			"%w: external binding version %q",
			ErrBindingUnavailable,
			version,
		)
	}

	domainRequest, err := externalWorkRequest(
		request,
	)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}
	rb, err := binding.Bind(ctx, domainRequest)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}
	semantic, err := externalSemanticBinding(
		request.WorkItem,
		rb.SemanticBinding,
	)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	if rb.Wait != nil && rb.ImmediateOutput != nil {
		return workflowsessionRuntime.BindResult{}, errors.New(
			"external binding returned both a durable wait and immediate output",
		)
	}
	result := workflowsessionRuntime.BindResult{
		SemanticBinding:      semantic,
		Wait:                 rb.Wait,
		ImmediateOutput:      rb.ImmediateOutput,
		ImmediateEffectState: rb.ImmediateEffectState,
	}
	switch {
	case rb.Wait != nil:
		result.Private = boundExternal{
			binding: binding,
			private: rb.Private,
		}
	case rb.ImmediateOutput != nil:
		// Immediate domain output is durable at the Runtime boundary. It has
		// no subsequent domain wait or private execution state.
		result.Private = nil
	default:
		result.Private = boundExternal{
			binding: binding,
			private: rb.Private,
		}
	}
	return result, nil
}

func wrapExternalWaitResolution(
	item workflowsessionRuntime.WorkItem,
	current boundExternal,
	result workflowsessionRuntime.WaitResolutionResult,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	if !result.Resume {
		return result, nil
	}
	if result.Bound == nil {
		return workflowsessionRuntime.WaitResolutionResult{}, errors.New(
			"external wait resolution returned no bound work",
		)
	}

	semantic, err := externalSemanticBinding(
		item,
		result.Bound.SemanticBinding,
	)
	if err != nil {
		return workflowsessionRuntime.WaitResolutionResult{}, err
	}
	result.Bound = &workflowsessionRuntime.BoundWork{
		SemanticBinding: semantic,
		Private: boundExternal{
			binding: current.binding,
			private: result.Bound.Private,
		},
	}
	return result, nil
}

func externalWorkRequest(
	request workflowsessionRuntime.WorkDispatchRequest,
) (workbinding.Request, error) {
	item := request.WorkItem
	input, err := externalWorkInput(item)
	if err != nil {
		return workbinding.Request{}, err
	}
	contextValue, err := externalWorkContext(item)
	if err != nil {
		return workbinding.Request{}, err
	}
	return workbinding.Request{
		ExecutionID:    request.Execution.ID,
		WorkItemID:     item.ID,
		AttemptID:      externalAttemptID(request.Execution, item.ID),
		Effect:         item.Effect,
		IdempotencyKey: item.Effect.IdempotencyKey,
		Input:          input,
		Context:        contextValue,
		Ports:          cloneExternalPortInputs(item.PortInputs),
		Stream:         request.PortStream,
	}, nil
}

func externalWaitRequest(
	request workflowsessionRuntime.WaitResolutionRequest,
) (workbinding.WaitRequest, error) {
	input, err := externalWorkInput(request.WorkItem)
	if err != nil {
		return workbinding.WaitRequest{}, err
	}
	contextValue, err := externalWorkContext(request.WorkItem)
	if err != nil {
		return workbinding.WaitRequest{}, err
	}
	return workbinding.WaitRequest{
		Wait:           request.Wait,
		Resolution:     request.Resolution,
		Response:       request.Response.Clone(),
		ExecutionID:    request.Execution.ID,
		WorkItemID:     request.WorkItem.ID,
		AttemptID:      externalAttemptID(request.Execution, request.WorkItem.ID),
		Effect:         request.WorkItem.Effect,
		IdempotencyKey: request.WorkItem.Effect.IdempotencyKey,
		Input:          input,
		Context:        contextValue,
		Ports:          cloneExternalPortInputs(request.WorkItem.PortInputs),
	}, nil
}

func externalAttemptID(
	execution workflowsessionRuntime.Execution,
	workItemID workflowsessionRuntime.WorkItemID,
) workflowsessionRuntime.AttemptID {
	for _, attempt := range slices.Backward(execution.Attempts) {
		if attempt.WorkItemID == workItemID &&
			attempt.State == workflowsessionRuntime.AttemptStateDispatched {
			return attempt.ID
		}
	}
	return ""
}

func externalWorkContext(
	item workflowsessionRuntime.WorkItem,
) (jsonutil.CanonicalValue, error) {
	switch item.Type {
	case workflowsessionRuntime.WorkItemTypeService:
		if item.Input.Service == nil {
			return nil, errors.New("service work item payload is missing")
		}
		return item.Input.Service.Context.Clone(), nil

	case workflowsessionRuntime.WorkItemTypeActivity:
		if item.Input.Activity == nil {
			return nil, errors.New("activity work item payload is missing")
		}
		return item.Input.Activity.Context.Clone(), nil

	default:
		return nil, fmt.Errorf(
			"unsupported external work item type %q",
			item.Type,
		)
	}
}

func externalWorkInput(
	item workflowsessionRuntime.WorkItem,
) (jsonutil.CanonicalValue, error) {
	switch item.Type {
	case workflowsessionRuntime.WorkItemTypeService:
		if item.Input.Service == nil {
			return nil, errors.New("service work item payload is missing")
		}
		return item.Input.Service.Input.Clone(), nil

	case workflowsessionRuntime.WorkItemTypeActivity:
		if item.Input.Activity == nil {
			return nil, errors.New("activity work item payload is missing")
		}
		return item.Input.Activity.Input.Clone(), nil

	default:
		return nil, fmt.Errorf(
			"unsupported external work item type %q",
			item.Type,
		)
	}
}

func externalSemanticBinding(
	item workflowsessionRuntime.WorkItem,
	binding workflowsessionRuntime.SemanticBinding,
) (workflowsessionRuntime.SemanticBinding, error) {
	if binding.Service != nil || binding.Activity != nil {
		return workflowsessionRuntime.SemanticBinding{}, errors.New(
			"external binding returned an unexpected dispatch plan",
		)
	}

	switch item.Type {
	case workflowsessionRuntime.WorkItemTypeService:
		if item.Input.Service == nil {
			return workflowsessionRuntime.SemanticBinding{}, errors.New(
				"service work item payload is missing",
			)
		}
		binding.Service = &workflowsessionRuntime.ServiceDispatchPlan{
			ID:             item.Input.Service.ServiceID,
			BindingVersion: item.Input.Service.BindingVersion,
			Input:          item.Input.Service.Input.Clone(),
			Context:        item.Input.Service.Context.Clone(),
			Ports:          cloneExternalPortPlans(item.Ports),
			PortInputs:     cloneExternalPortInputs(item.PortInputs),
			Effect:         item.Effect,
		}

	case workflowsessionRuntime.WorkItemTypeActivity:
		if item.Input.Activity == nil {
			return workflowsessionRuntime.SemanticBinding{}, errors.New(
				"activity work item payload is missing",
			)
		}
		binding.Activity = &workflowsessionRuntime.ActivityDispatchPlan{
			ID:             item.Input.Activity.ActivityID,
			BindingVersion: item.Input.Activity.BindingVersion,
			Input:          item.Input.Activity.Input.Clone(),
			Context:        item.Input.Activity.Context.Clone(),
			Ports:          cloneExternalPortPlans(item.Ports),
			PortInputs:     cloneExternalPortInputs(item.PortInputs),
			Effect:         item.Effect,
		}

	default:
		return workflowsessionRuntime.SemanticBinding{}, fmt.Errorf(
			"unsupported external work item type %q",
			item.Type,
		)
	}

	if err := binding.Validate(); err != nil {
		return workflowsessionRuntime.SemanticBinding{}, err
	}
	return binding, nil
}

func cloneExternalPortPlans(
	values []workflowsessionRuntime.PortPlan,
) []workflowsessionRuntime.PortPlan {
	if len(values) == 0 {
		return nil
	}
	output := make([]workflowsessionRuntime.PortPlan, len(values))
	for index := range values {
		output[index] = values[index]
		output[index].Schema = values[index].Schema.Clone()
		output[index].ChannelSchema = values[index].ChannelSchema.Clone()
	}
	return output
}

func requireExternalPortCapabilities(
	binding workbinding.Binding,
	item workflowsessionRuntime.WorkItem,
	request workbinding.Request,
) error {
	needsContext := len(request.Context) != 0
	needsInputPorts := len(request.Ports) != 0
	needsFinalOutput := false
	needsOutputStream := false
	for _, plan := range item.Ports {
		if plan.Direction != workflowsessionRuntime.WorkflowPortDirectionOutput {
			continue
		}
		if plan.Stream {
			needsOutputStream = true
		} else {
			needsFinalOutput = true
		}
	}
	if !needsContext &&
		!needsInputPorts &&
		!needsFinalOutput &&
		!needsOutputStream {
		return nil
	}

	capability, found := binding.(workbinding.PortCapability)
	if !found {
		return errors.New(
			"external binding does not support workflow port transport",
		)
	}
	support := capability.WorkflowPortCapabilities()
	switch {
	case needsContext && !support.Context:
		return errors.New(
			"external binding does not support workflow context",
		)
	case needsInputPorts && !support.InputPorts:
		return errors.New(
			"external binding does not support workflow input ports",
		)
	case needsFinalOutput && !support.FinalOutputPorts:
		return errors.New(
			"external binding does not support workflow final output ports",
		)
	case needsOutputStream && !support.OutputStream:
		return errors.New(
			"external binding does not support workflow output streams",
		)
	default:
		return nil
	}
}

func cloneExternalPortInputs(
	values []workflowsessionRuntime.PortInput,
) []workflowsessionRuntime.PortInput {
	if len(values) == 0 {
		return nil
	}
	output := make([]workflowsessionRuntime.PortInput, len(values))
	for index := range values {
		output[index] = values[index]
		output[index].Values = make(
			[]jsonutil.CanonicalValue,
			len(values[index].Values),
		)
		for valueIndex := range values[index].Values {
			output[index].Values[valueIndex] = values[index].Values[valueIndex].Clone()
		}
	}
	return output
}

func (b *Binder) validateExternalPortPlans(
	request workflowsessionRuntime.WorkDispatchRequest,
) error {
	switch request.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeService:
		if request.WorkItem.Input.Service == nil {
			return errors.New("service work item payload is missing")
		}
		binding, found := b.Bindings.Service(
			request.WorkItem.Input.Service.ServiceID,
		)
		if !found {
			return ErrBindingUnavailable
		}
		domainRequest, err := externalWorkRequest(
			request,
		)
		if err != nil {
			return err
		}
		return requireExternalPortCapabilities(
			binding,
			request.WorkItem,
			domainRequest,
		)

	case workflowsessionRuntime.WorkItemTypeActivity:
		if request.WorkItem.Input.Activity == nil {
			return errors.New("activity work item payload is missing")
		}
		binding, found := b.Bindings.Activity(
			request.WorkItem.Input.Activity.ActivityID,
		)
		if !found {
			return ErrBindingUnavailable
		}
		domainRequest, err := externalWorkRequest(
			request,
		)
		if err != nil {
			return err
		}
		return requireExternalPortCapabilities(binding, request.WorkItem, domainRequest)
	default:
		return errors.New("external port validation has another work item type")
	}
}
