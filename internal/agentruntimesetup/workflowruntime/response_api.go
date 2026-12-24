package workflowruntime

import (
	"context"
	"errors"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// WorkflowResponseTarget identifies one Workflow-owned response without
// exposing its internal Base turn identity.
type WorkflowResponseTarget struct {
	SessionID   basesession.SessionID              `json:"sessionID"`
	ExecutionID workflowsessionRuntime.ExecutionID `json:"executionID"`
	WorkItemID  workflowsessionRuntime.WorkItemID  `json:"workItemID"`
}

func (t WorkflowResponseTarget) Validate() error {
	if err := basesession.ValidateID(
		"workflow response session id",
		string(t.SessionID),
	); err != nil {
		return err
	}
	if err := basesession.ValidateID(
		"workflow response execution id",
		string(t.ExecutionID),
	); err != nil {
		return err
	}
	return basesession.ValidateID(
		"workflow response work item id",
		string(t.WorkItemID),
	)
}

// WorkflowResponseOperationFactsRequest identifies one exact ModelOperation
// through public Workflow response identities. It deliberately does not accept
// a Base Turn ID from the frontend.
type WorkflowResponseOperationFactsRequest struct {
	Target      WorkflowResponseTarget       `json:"target"`
	OperationID basesession.ModelOperationID `json:"operationID"`
}

func (r WorkflowResponseOperationFactsRequest) Validate() error {
	if err := r.Target.Validate(); err != nil {
		return err
	}
	return basesession.ValidateID(
		"workflow response operation id",
		string(r.OperationID),
	)
}

// WorkflowResponseOperationFacts contains only safe recorded facts for a
// selected response operation. Base Turn identity and opaque provider values
// remain internal to the backend.
type WorkflowResponseOperationFacts struct {
	SessionID   basesession.SessionID                   `json:"sessionID"`
	ExecutionID workflowsessionRuntime.ExecutionID      `json:"executionID"`
	WorkItemID  workflowsessionRuntime.WorkItemID       `json:"workItemID"`
	Operation   basesession.RecordedModelOperationFacts `json:"operation"`
}

// WorkflowResponseCommandMeta supplies optional optimistic revisions for
// response commands. Use SessionRevision from the Session and Revision from
// the response presentation.
type WorkflowResponseCommandMeta struct {
	ID                       basesession.CommandID `json:"id"`
	ExpectedSessionRevision  *basesession.Revision `json:"expectedSessionRevision,omitempty"`
	ExpectedResponseRevision *basesession.Revision `json:"expectedResponseRevision,omitempty"`
}

func (m WorkflowResponseCommandMeta) baseMeta() basesession.CommandMeta {
	return basesession.CommandMeta{
		ID:                      m.ID,
		ExpectedSessionRevision: m.ExpectedSessionRevision,
		ExpectedTurnRevision:    m.ExpectedResponseRevision,
	}
}

type WorkflowResponseControlKind string

const (
	WorkflowResponseUpdateContinuation WorkflowResponseControlKind = "updateContinuation"
	WorkflowResponseContinue           WorkflowResponseControlKind = "continue"
	WorkflowResponseExecuteCalls       WorkflowResponseControlKind = "executeCalls"
	WorkflowResponseRetryCall          WorkflowResponseControlKind = "retryCall"
	WorkflowResponseSkipCall           WorkflowResponseControlKind = "skipCall"
	WorkflowResponseCompleteCallError  WorkflowResponseControlKind = "completeCallAsError"
	WorkflowResponseResolveWait        WorkflowResponseControlKind = "resolveWait"
	WorkflowResponseSetAutomationHold  WorkflowResponseControlKind = "setAutomationHold"
	WorkflowResponsePause              WorkflowResponseControlKind = "pause"
	WorkflowResponseResume             WorkflowResponseControlKind = "resume"
	WorkflowResponseCancel             WorkflowResponseControlKind = "cancel"
)

// WorkflowResponseControlCommand covers the existing response controls using
// Workflow identities. Only fields used by Kind need to be supplied.
type WorkflowResponseControlCommand struct {
	Meta   WorkflowResponseCommandMeta `json:"meta"`
	Target WorkflowResponseTarget      `json:"target"`
	Kind   WorkflowResponseControlKind `json:"kind"`

	Continuation          *basesession.Continuation       `json:"continuation,omitempty"`
	ExpectedInputRevision *basesession.Revision           `json:"expectedInputRevision,omitempty"`
	CallIDs               []basesession.ToolCallID        `json:"callIDs,omitempty"`
	CallID                basesession.ToolCallID          `json:"callID,omitempty"`
	Continue              bool                            `json:"continue,omitempty"`
	Error                 string                          `json:"error,omitempty"`
	WaitID                basesession.WaitID              `json:"waitID,omitempty"`
	Resolution            basesession.WaitResolution      `json:"resolution,omitempty"`
	WaitInput             jsonutil.CanonicalValue         `json:"waitInput,omitempty"`
	Tools                 bool                            `json:"tools,omitempty"`
	ContinuationHold      bool                            `json:"continuationHold,omitempty"`
	Enabled               bool                            `json:"enabled,omitempty"`
	HoldScope             basesession.AutomationHoldScope `json:"holdScope,omitempty"`
	Reason                string                          `json:"reason,omitempty"`
}

// WorkflowResponseAppTarget identifies an App attached to a current or
// historical response attempt.
type WorkflowResponseAppTarget struct {
	SessionID     basesession.SessionID              `json:"sessionID"`
	ExecutionID   workflowsessionRuntime.ExecutionID `json:"executionID"`
	WorkItemID    workflowsessionRuntime.WorkItemID  `json:"workItemID"`
	AppInstanceID basesession.AppInstanceID          `json:"appInstanceID"`
}

type OpenWorkflowResponseAppViewCommand struct {
	Meta   WorkflowResponseCommandMeta `json:"meta"`
	Target WorkflowResponseAppTarget   `json:"target"`
	ViewID basesession.AppViewID       `json:"viewID"`
}

type ExecuteWorkflowResponseAppToolCommand struct {
	Meta      WorkflowResponseCommandMeta `json:"meta"`
	Target    WorkflowResponseAppTarget   `json:"target"`
	ViewID    basesession.AppViewID       `json:"viewID"`
	ToolName  string                      `json:"toolName"`
	Arguments jsonutil.CanonicalValue     `json:"arguments,omitempty"`
}

type StageWorkflowResponseAppContextCommand struct {
	Meta   WorkflowResponseCommandMeta  `json:"meta"`
	Target WorkflowResponseAppTarget    `json:"target"`
	ViewID basesession.AppViewID        `json:"viewID"`
	Update basesession.AppContextUpdate `json:"update"`
}

type ReadWorkflowResponseAppResourceRequest struct {
	Target      WorkflowResponseAppTarget `json:"target"`
	ViewID      basesession.AppViewID     `json:"viewID"`
	ResourceURI string                    `json:"resourceURI,omitempty"`
}

type ReadWorkflowResponseAppToolResultRequest struct {
	Target     WorkflowResponseAppTarget `json:"target"`
	ViewID     basesession.AppViewID     `json:"viewID"`
	ToolCallID basesession.ToolCallID    `json:"toolCallID"`
}

func (t WorkflowResponseAppTarget) responseTarget() WorkflowResponseTarget {
	return WorkflowResponseTarget{
		SessionID:   t.SessionID,
		ExecutionID: t.ExecutionID,
		WorkItemID:  t.WorkItemID,
	}
}

// ControlResponse routes existing response controls to their Base owner.
func (s *SessionService) ControlResponse(
	ctx context.Context,
	command WorkflowResponseControlCommand,
) (*SessionCommandReceipt, error) {
	target := command.Target
	turnID, err := s.workflow.CurrentResponseTurnID(
		ctx,
		target.SessionID,
		target.ExecutionID,
		target.WorkItemID,
	)
	if err != nil {
		return nil, err
	}

	meta := command.Meta.baseMeta()
	var receipt *basesession.CommandReceipt

	switch command.Kind {
	case WorkflowResponseUpdateContinuation:
		if command.Continuation == nil {
			return nil, errors.New("continuation input is required")
		}
		receipt, err = s.base.UpdateContinuationInput(ctx, basesession.UpdateContinuationInputCommand{
			Meta:                  meta,
			SessionID:             target.SessionID,
			TurnID:                turnID,
			ExpectedInputRevision: command.ExpectedInputRevision,
			Input:                 *command.Continuation,
		})

	case WorkflowResponseContinue:
		receipt, err = s.base.ContinueTurn(ctx, basesession.ContinueTurnCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID,
		})

	case WorkflowResponseExecuteCalls:
		receipt, err = s.base.ExecuteCalls(ctx, basesession.ExecuteCallsCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID,
			CallIDs: command.CallIDs, Continue: command.Continue,
		})

	case WorkflowResponseRetryCall:
		receipt, err = s.base.RetryCall(ctx, basesession.RetryCallCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID, CallID: command.CallID,
		})

	case WorkflowResponseSkipCall:
		receipt, err = s.base.SkipCall(ctx, basesession.SkipCallCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID, CallID: command.CallID,
		})

	case WorkflowResponseCompleteCallError:
		receipt, err = s.base.CompleteCallAsError(ctx, basesession.CompleteCallAsErrorCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID,
			CallID: command.CallID, Error: command.Error,
		})

	case WorkflowResponseResolveWait:
		receipt, err = s.base.ResolveWait(ctx, basesession.ResolveWaitCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID,
			WaitID: command.WaitID, Resolution: command.Resolution, Input: command.WaitInput,
		})

	case WorkflowResponseSetAutomationHold:
		receipt, err = s.base.SetAutomationHold(ctx, basesession.SetAutomationHoldCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID,
			Tools: command.Tools, Continuation: command.ContinuationHold,
			Enabled: command.Enabled, Scope: command.HoldScope,
		})

	case WorkflowResponsePause:
		receipt, err = s.base.PauseTurn(ctx, basesession.PauseTurnCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID,
		})

	case WorkflowResponseResume:
		receipt, err = s.base.ResumeTurn(ctx, basesession.ResumeTurnCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID,
		})

	case WorkflowResponseCancel:
		receipt, err = s.base.CancelTurn(ctx, basesession.CancelTurnCommand{
			Meta: meta, SessionID: target.SessionID, TurnID: turnID, Reason: command.Reason,
		})

	default:
		return nil, fmt.Errorf("unsupported workflow response control %q", command.Kind)
	}

	return s.workflowResponseCommandResult(ctx, target, receipt, err)
}

func (s *SessionService) responseAppTurnID(
	ctx context.Context,
	target WorkflowResponseAppTarget,
) (basesession.TurnID, error) {
	ids, err := s.workflow.ResponseTurnIDs(
		ctx,
		target.SessionID,
		target.ExecutionID,
		target.WorkItemID,
	)
	if err != nil {
		return "", err
	}
	for _, id := range ids {
		found, lookupErr := s.base.HasResponseApp(
			ctx,
			target.SessionID,
			id,
			target.AppInstanceID,
		)
		if errors.Is(lookupErr, basesession.ErrTurnNotFound) {
			continue
		}
		if lookupErr != nil {
			return "", lookupErr
		}
		if found {
			return id, nil
		}
	}
	return "", errors.New("app instance is unavailable for this workflow response")
}

func (s *SessionService) workflowResponseCommandResult(
	ctx context.Context,
	target WorkflowResponseTarget,
	receipt *basesession.CommandReceipt,
	commandErr error,
) (*SessionCommandReceipt, error) {
	receipt, commandErr = s.baseCommandResult(ctx, receipt, commandErr)
	if receipt == nil {
		return nil, commandErr
	}

	output := receiptFromBase(receipt)
	output.ExecutionID = target.ExecutionID
	output.WorkItemIDs = []workflowsessionRuntime.WorkItemID{target.WorkItemID}
	output.SessionRevision = receipt.SessionRevision
	output.ResponseRevision = receipt.TurnRevision
	output.TurnID = ""
	output.TurnRevision = 0
	return output, commandErr
}

func (s *SessionService) OpenWorkflowResponseAppView(
	ctx context.Context,
	command OpenWorkflowResponseAppViewCommand,
) (*SessionCommandReceipt, error) {
	turnID, err := s.responseAppTurnID(ctx, command.Target)
	if err != nil {
		return nil, err
	}
	receipt, err := s.base.OpenAppView(ctx, basesession.OpenAppViewCommand{
		Meta:          command.Meta.baseMeta(),
		SessionID:     command.Target.SessionID,
		TurnID:        turnID,
		AppInstanceID: command.Target.AppInstanceID,
		ViewID:        command.ViewID,
	})
	output, err := s.workflowResponseCommandResult(ctx, command.Target.responseTarget(), receipt, err)
	if output != nil && output.Accepted {
		output.AppInstanceIDs = []basesession.AppInstanceID{command.Target.AppInstanceID}
	}
	return output, err
}

func (s *SessionService) ExecuteWorkflowResponseAppTool(
	ctx context.Context,
	command ExecuteWorkflowResponseAppToolCommand,
) (*SessionCommandReceipt, error) {
	turnID, err := s.responseAppTurnID(ctx, command.Target)
	if err != nil {
		return nil, err
	}
	receipt, err := s.base.ExecuteAppTool(ctx, basesession.ExecuteAppToolCommand{
		Meta:          command.Meta.baseMeta(),
		SessionID:     command.Target.SessionID,
		TurnID:        turnID,
		AppInstanceID: command.Target.AppInstanceID,
		ViewID:        command.ViewID,
		ToolName:      command.ToolName,
		Arguments:     command.Arguments,
	})
	return s.workflowResponseCommandResult(ctx, command.Target.responseTarget(), receipt, err)
}

func (s *SessionService) StageWorkflowResponseAppContext(
	ctx context.Context,
	command StageWorkflowResponseAppContextCommand,
) (*SessionCommandReceipt, error) {
	turnID, err := s.responseAppTurnID(ctx, command.Target)
	if err != nil {
		return nil, err
	}
	receipt, err := s.base.StageAppContext(ctx, basesession.StageAppContextCommand{
		Meta:          command.Meta.baseMeta(),
		SessionID:     command.Target.SessionID,
		TurnID:        turnID,
		AppInstanceID: command.Target.AppInstanceID,
		ViewID:        command.ViewID,
		Update:        command.Update,
	})
	return s.workflowResponseCommandResult(ctx, command.Target.responseTarget(), receipt, err)
}

// ReadWorkflowResponseAppResource reads the requested App resource through the
// existing App policy and view checks. It returns the concrete MCP result.
func (s *SessionService) ReadWorkflowResponseAppResource(
	ctx context.Context,
	request ReadWorkflowResponseAppResourceRequest,
) (mcpServer.MCPReadResourceResponseBody, error) {
	turnID, err := s.responseAppTurnID(ctx, request.Target)
	if err != nil {
		return mcpServer.MCPReadResourceResponseBody{}, err
	}
	result, err := s.base.ReadAppResource(ctx, basesession.ReadAppResourceRequest{
		SessionID:     request.Target.SessionID,
		TurnID:        turnID,
		AppInstanceID: request.Target.AppInstanceID,
		ViewID:        request.ViewID,
		ResourceURI:   request.ResourceURI,
	})
	if err != nil {
		return mcpServer.MCPReadResourceResponseBody{}, err
	}

	var body mcpServer.MCPReadResourceResponseBody
	if err := jsonutil.DecodeCanonicalInto(result.Content, &body); err != nil {
		return mcpServer.MCPReadResourceResponseBody{}, err
	}
	return body, nil
}

// ReadWorkflowResponseAppToolResult reads an already stored Tool result. This
// is useful when a view opens after the result event was delivered.
func (s *SessionService) ReadWorkflowResponseAppToolResult(
	ctx context.Context,
	request ReadWorkflowResponseAppToolResultRequest,
) (workflowsessionRuntime.WorkflowResponseAppToolResult, error) {
	turnID, err := s.responseAppTurnID(ctx, request.Target)
	if err != nil {
		return workflowsessionRuntime.WorkflowResponseAppToolResult{}, err
	}
	result, err := s.base.ReadAppToolResult(
		ctx,
		request.Target.SessionID,
		turnID,
		request.Target.AppInstanceID,
		request.ViewID,
		request.ToolCallID,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowResponseAppToolResult{}, err
	}
	return workflowsessionRuntime.BuildWorkflowResponseAppToolResult(
		request.Target.AppInstanceID,
		result,
	)
}
