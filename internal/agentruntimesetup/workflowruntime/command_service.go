package workflowruntime

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

var (
	errWorkflowCommandServiceDependencies = errors.New(
		"workflow command service dependencies are incomplete",
	)
	errWorkflowCommandServiceUnavailable = errors.New(
		"workflow command service is unavailable",
	)
)

// WorkflowCommandRuntime is the narrow Runtime command surface used by
// setup-owned Workflow command preparation. Runtime receives only prepared
// ProgramSnapshot values and remains independent from Artifact and setup
// packages.
type WorkflowCommandRuntime interface {
	FindCommandReceipt(
		ctx context.Context,
		sessionID basesession.SessionID,
		meta workflowsessionRuntime.CommandMeta,
		payload any,
	) (*workflowsessionRuntime.CommandReceipt, bool, error)
	GetSession(
		ctx context.Context,
		id basesession.SessionID,
	) (workflowsessionRuntime.Session, error)
	StartWorkflow(
		ctx context.Context,
		command workflowsessionRuntime.StartWorkflowCommand,
	) (*workflowsessionRuntime.CommandReceipt, error)
	RegisterWorkflowTriggers(
		ctx context.Context,
		command workflowsessionRuntime.RegisterWorkflowTriggersCommand,
	) (*workflowsessionRuntime.CommandReceipt, error)
}

// WorkflowCommandService owns setup-time Workflow command preparation.
//
// It performs durable duplicate receipt lookup before it accesses current
// Artifact, Workflow, or setup resources. The Wails wrapper delegates to this
// service and does not own Artifact preparation.
type WorkflowCommandService struct {
	runtime   WorkflowCommandRuntime
	admission *Admission
}

type WorkflowStartRequest struct {
	Meta        workflowsessionRuntime.CommandMeta `json:"meta"`
	SessionID   basesession.SessionID              `json:"sessionID"`
	ExecutionID workflowsessionRuntime.ExecutionID `json:"executionID,omitempty"`
	Workflow    basesession.ArtifactSelection      `json:"workflow"`
	Input       jsonutil.CanonicalValue            `json:"input"`
}

type WorkflowTriggerRegistrationRequest struct {
	Meta      workflowsessionRuntime.CommandMeta `json:"meta"`
	SessionID basesession.SessionID              `json:"sessionID"`
	Workflow  basesession.ArtifactSelection      `json:"workflow"`
}

func NewWorkflowCommandService(
	runtime WorkflowCommandRuntime,
	admission *Admission,
) (*WorkflowCommandService, error) {
	if runtime == nil || admission == nil {
		return nil, errWorkflowCommandServiceDependencies
	}
	return &WorkflowCommandService{
		runtime:   runtime,
		admission: admission,
	}, nil
}

// StartWorkflow resolves the durable command identity before it prepares the
// Workflow. A duplicate therefore succeeds without requiring current source
// files, Artifact state, or setup-domain resources.
func (s *WorkflowCommandService) StartWorkflow(
	ctx context.Context,
	request WorkflowStartRequest,
) (*workflowsessionRuntime.CommandReceipt, error) {
	runtime, admission, err := s.ready()
	if err != nil {
		return nil, err
	}

	identity := workflowsessionRuntime.WorkflowStartCommandIdentity{
		Meta:        request.Meta,
		SessionID:   request.SessionID,
		ExecutionID: request.ExecutionID,
		Workflow:    request.Workflow,
		Input:       request.Input,
	}
	receipt, found, err := runtime.FindCommandReceipt(
		ctx,
		request.SessionID,
		request.Meta,
		identity,
	)
	if err != nil || found {
		return receipt, err
	}

	session, err := runtime.GetSession(ctx, request.SessionID)
	if err != nil {
		return nil, err
	}
	defaults := basesession.InvocationDefaultsFromConfiguration(session.Defaults)
	program, err := admission.PrepareWorkflow(
		ctx,
		PreparationRequest{
			Workflow:           request.Workflow,
			Input:              request.Input,
			InvocationDefaults: &defaults,
		},
	)
	if err != nil {
		return &workflowsessionRuntime.CommandReceipt{
			CommandID:   request.Meta.ID,
			SessionID:   request.SessionID,
			ExecutionID: request.ExecutionID,
			Message:     err.Error(),
		}, nil
	}

	return runtime.StartWorkflow(
		ctx,
		workflowsessionRuntime.StartWorkflowCommand{
			Meta:            request.Meta,
			SessionID:       request.SessionID,
			ExecutionID:     request.ExecutionID,
			Program:         program,
			CommandIdentity: &identity,
		},
	)
}

// RegisterWorkflowTriggers resolves the durable command identity before it
// prepares the input-unbound trigger ProgramSnapshot.
func (s *WorkflowCommandService) RegisterWorkflowTriggers(
	ctx context.Context,
	request WorkflowTriggerRegistrationRequest,
) (*workflowsessionRuntime.CommandReceipt, error) {
	runtime, admission, err := s.ready()
	if err != nil {
		return nil, err
	}

	identity := workflowsessionRuntime.WorkflowTriggerRegistrationCommandIdentity{
		Meta:      request.Meta,
		SessionID: request.SessionID,
		Workflow:  request.Workflow,
	}
	receipt, found, err := runtime.FindCommandReceipt(
		ctx,
		request.SessionID,
		request.Meta,
		identity,
	)
	if err != nil || found {
		return receipt, err
	}

	session, err := runtime.GetSession(ctx, request.SessionID)
	if err != nil {
		return nil, err
	}
	defaults := basesession.InvocationDefaultsFromConfiguration(session.Defaults)
	program, err := admission.PrepareWorkflowTriggers(
		ctx,
		TriggerPreparationRequest{
			Workflow:           request.Workflow,
			Bindings:           nil,
			InvocationDefaults: &defaults,
		},
	)
	if err != nil {
		return &workflowsessionRuntime.CommandReceipt{
			CommandID: request.Meta.ID,
			SessionID: request.SessionID,
			Message:   err.Error(),
		}, nil
	}

	return runtime.RegisterWorkflowTriggers(
		ctx,
		workflowsessionRuntime.RegisterWorkflowTriggersCommand{
			Meta:            request.Meta,
			SessionID:       request.SessionID,
			Program:         program,
			CommandIdentity: &identity,
		},
	)
}

func (s *WorkflowCommandService) ready() (
	WorkflowCommandRuntime,
	*Admission,
	error,
) {
	if s == nil || s.runtime == nil || s.admission == nil {
		return nil, nil, errWorkflowCommandServiceUnavailable
	}
	return s.runtime, s.admission, nil
}
