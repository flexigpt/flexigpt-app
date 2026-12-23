package workflowsession

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// WorkflowResponseAppPresentation identifies an MCP App through its owning
// Workflow response. It contains no private App route or attachment content.
type WorkflowResponseAppPresentation struct {
	ExecutionID       ExecutionID               `json:"executionID"`
	WorkItemID        WorkItemID                `json:"workItemID"`
	AppInstanceID     basesession.AppInstanceID `json:"appInstanceID"`
	OriginToolCallID  basesession.ToolCallID    `json:"originToolCallID"`
	ServerID          string                    `json:"serverID"`
	ResourceURI       string                    `json:"resourceURI,omitempty"`
	Views             []basesession.AppViewID   `json:"views,omitempty"`
	CreatedAt         time.Time                 `json:"createdAt"`
	Available         bool                      `json:"available"`
	UnavailableReason string                    `json:"unavailableReason,omitempty"`

	AllowAppInitiatedToolCalls       bool `json:"allowAppInitiatedToolCalls"`
	RequireApprovalForOpenLink       bool `json:"requireApprovalForOpenLink"`
	RequireApprovalForContextUpdates bool `json:"requireApprovalForContextUpdates"`
}

// WorkflowResponseAppToolResult is an MCP Tool result for an App. Content is
// the Tool result supplied by the MCP server, not a materialized Session
// attachment. StructuredContent is arbitrary MCP JSON.
type WorkflowResponseAppToolResult struct {
	AppInstanceID     basesession.AppInstanceID `json:"appInstanceID"`
	ToolCallID        basesession.ToolCallID    `json:"toolCallID"`
	ResultID          basesession.ToolResultID  `json:"resultID,omitempty"`
	ToolName          string                    `json:"toolName,omitempty"`
	IsError           bool                      `json:"isError"`
	Error             string                    `json:"error,omitempty"`
	Content           []mcpServer.MCPContent    `json:"content"`
	StructuredContent any                       `json:"structuredContent,omitempty"`
}

// ResponseTurnIDs returns the internal current and historical Base turn
// identities for one Workflow WorkItem. This method is not a Wails API.
func (r *Runtime) ResponseTurnIDs(
	_ context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
) ([]basesession.TurnID, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return nil, ErrRuntimeClosed
	}
	_, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		return nil, err
	}
	item := mutableWorkItem(execution, workItemID)
	if item == nil || item.Type != WorkItemTypeBaseTurn || item.Input.BaseTurn == nil {
		return nil, errors.New("workflow response is unavailable")
	}

	ids := responseWorkItemTurnIDs(execution, item)
	if len(ids) == 0 {
		return nil, errors.New("workflow response has no admitted interaction")
	}
	return ids, nil
}

// CurrentResponseTurnID resolves only the current interaction. It does not
// fall back to an older attempt while a retry is being prepared.
func (r *Runtime) CurrentResponseTurnID(
	_ context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
) (basesession.TurnID, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return "", ErrRuntimeClosed
	}
	_, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		return "", err
	}
	item := mutableWorkItem(execution, workItemID)
	if item == nil ||
		item.Type != WorkItemTypeBaseTurn ||
		item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil ||
		item.Input.BaseTurn.Reference.TurnID == "" {
		return "", errors.New("current workflow response is unavailable")
	}
	return item.Input.BaseTurn.Reference.TurnID, nil
}

func responseWorkItemTurnIDs(
	execution *Execution,
	item *WorkItem,
) []basesession.TurnID {
	if execution == nil || item == nil || item.Input.BaseTurn == nil {
		return nil
	}

	output := make([]basesession.TurnID, 0)
	if reference := item.Input.BaseTurn.Reference; reference != nil && reference.TurnID != "" {
		output = append(output, reference.TurnID)
	}
	for _, attempt := range slices.Backward(execution.Attempts) {

		if attempt.WorkItemID != item.ID ||
			attempt.BaseTurnID == "" ||
			slices.Contains(output, attempt.BaseTurnID) {
			continue
		}
		output = append(output, attempt.BaseTurnID)
	}
	return output
}

// responseTurnLocationsLocked includes terminal and historical attempts.
// App views can remain readable after their response WorkItem has completed.
func (r *Runtime) responseTurnLocationsLocked(
	sessionID basesession.SessionID,
	turnID basesession.TurnID,
) []baseTurnLocation {
	session := r.sessions[sessionID]
	if session == nil {
		return nil
	}

	output := make([]baseTurnLocation, 0)
	for executionIndex := range session.Executions {
		execution := &session.Executions[executionIndex]
		for itemIndex := range execution.WorkItems {
			item := &execution.WorkItems[itemIndex]
			if item.Type != WorkItemTypeBaseTurn ||
				!slices.Contains(responseWorkItemTurnIDs(execution, item), turnID) {
				continue
			}
			output = append(output, baseTurnLocation{
				sessionID:   sessionID,
				executionID: execution.ID,
				workItemID:  item.ID,
				turnID:      turnID,
			})
		}
	}
	return output
}

// BuildWorkflowResponseAppsForTurn returns public App presentation facts for
// one response. A missing policy uses conservative approval defaults.
func BuildWorkflowResponseAppsForTurn(
	executionID ExecutionID,
	workItemID WorkItemID,
	turn basesession.Turn,
) []WorkflowResponseAppPresentation {
	output := make([]WorkflowResponseAppPresentation, 0, len(turn.Apps))
	for _, app := range turn.Apps {
		value := WorkflowResponseAppPresentation{
			ExecutionID:                      executionID,
			WorkItemID:                       workItemID,
			AppInstanceID:                    app.ID,
			OriginToolCallID:                 app.OriginToolCallID,
			ServerID:                         app.ServerID,
			ResourceURI:                      app.ResourceURI,
			Views:                            append([]basesession.AppViewID(nil), app.Views...),
			CreatedAt:                        app.CreatedAt,
			Available:                        app.UnavailableReason == "",
			UnavailableReason:                app.UnavailableReason,
			RequireApprovalForOpenLink:       true,
			RequireApprovalForContextUpdates: true,
		}

		for _, call := range turn.ToolCalls {
			if call.ID != app.OriginToolCallID {
				continue
			}
			for _, result := range call.Results {
				if result.AppInstanceID != app.ID || len(result.App) == 0 {
					continue
				}

				var policy struct {
					AllowAppInitiatedToolCalls       *bool `json:"allowAppInitiatedToolCalls"`
					RequireApprovalForOpenLink       *bool `json:"requireApprovalForOpenLink"`
					RequireApprovalForContextUpdates *bool `json:"requireApprovalForContextUpdates"`
				}
				if json.Unmarshal(result.App, &policy) != nil {
					continue
				}
				if policy.AllowAppInitiatedToolCalls != nil {
					value.AllowAppInitiatedToolCalls = *policy.AllowAppInitiatedToolCalls
				}
				if policy.RequireApprovalForOpenLink != nil {
					value.RequireApprovalForOpenLink = *policy.RequireApprovalForOpenLink
				}
				if policy.RequireApprovalForContextUpdates != nil {
					value.RequireApprovalForContextUpdates = *policy.RequireApprovalForContextUpdates
				}
			}
			break
		}
		output = append(output, value)
	}
	return output
}

// BuildWorkflowResponseApps includes Apps belonging to current and historical
// attempts. The supplied Session must contain the Base turns used for the
// same snapshot.
func BuildWorkflowResponseApps(session Session) []WorkflowResponseAppPresentation {
	turns := make(map[basesession.TurnID]basesession.Turn, len(session.Turns))
	for _, turn := range session.Turns {
		turns[turn.ID] = turn
	}

	output := make([]WorkflowResponseAppPresentation, 0)
	for executionIndex := range session.Executions {
		execution := &session.Executions[executionIndex]
		for itemIndex := range execution.WorkItems {
			item := &execution.WorkItems[itemIndex]
			if item.Type != WorkItemTypeBaseTurn {
				continue
			}
			for _, turnID := range responseWorkItemTurnIDs(execution, item) {
				turn, found := turns[turnID]
				if !found {
					continue
				}
				output = append(
					output,
					BuildWorkflowResponseAppsForTurn(execution.ID, item.ID, turn)...,
				)
			}
		}
	}
	return output
}

// BuildWorkflowResponseAppToolResult converts one stored MCP Tool result into
// the concrete content shape consumed by an App host.
func BuildWorkflowResponseAppToolResult(
	appID basesession.AppInstanceID,
	result basesession.ToolResult,
) (WorkflowResponseAppToolResult, error) {
	output := WorkflowResponseAppToolResult{
		AppInstanceID: appID,
		ToolCallID:    result.CallID,
		ResultID:      result.ID,
		ToolName:      result.Name,
		IsError:       result.Kind != basesession.ToolResultKindSuccess,
		Error:         result.Error,
		Content:       []mcpServer.MCPContent{},
	}

	if len(result.Structured) != 0 && string(result.Structured) != "null" {
		var stored struct {
			Content           []mcpServer.MCPContent `json:"content"`
			StructuredContent any                    `json:"structuredContent"`
		}
		if err := json.Unmarshal(result.Structured, &stored); err != nil {
			return WorkflowResponseAppToolResult{}, fmt.Errorf(
				"decode stored MCP App Tool result: %w",
				err,
			)
		}
		output.Content = stored.Content
		output.StructuredContent = stored.StructuredContent
	}

	if len(output.Content) == 0 {
		text := result.Text
		if text == "" {
			text = result.Error
		}
		if text != "" {
			output.Content = []mcpServer.MCPContent{{
				Type: mcpServer.MCPContentTypeText,
				Text: text,
			}}
		}
	}
	if output.Content == nil {
		output.Content = []mcpServer.MCPContent{}
	}
	return output, nil
}

func responseAppToolResults(
	turn basesession.Turn,
	event basesession.RuntimeEvent,
) []WorkflowResponseAppToolResult {
	if event.Kind != basesession.RuntimeEventToolResultRecorded &&
		event.Kind != basesession.RuntimeEventToolCallFailed {
		return nil
	}

	var call *basesession.ToolCall
	for index := range turn.ToolCalls {
		if turn.ToolCalls[index].ID == event.ToolCallID {
			call = &turn.ToolCalls[index]
			break
		}
	}
	if call == nil {
		return nil
	}

	var result basesession.ToolResult
	if event.Kind == basesession.RuntimeEventToolResultRecorded {
		if jsonutil.DecodeCanonicalInto(event.Data, &result) != nil {
			return nil
		}
	} else {
		var failure basesession.ToolCallFailedEventData
		if jsonutil.DecodeCanonicalInto(event.Data, &failure) != nil {
			return nil
		}
		result = basesession.ToolResult{
			CallID: call.ID,
			Name:   call.Name,
			Kind:   basesession.ToolResultKindError,
			Text:   failure.Error,
			Error:  failure.Error,
		}
	}

	output := make([]WorkflowResponseAppToolResult, 0)
	for _, app := range turn.Apps {
		isOrigin := app.OriginToolCallID == call.ID
		isAppCall := call.Source == basesession.ToolCallSourceApp &&
			call.AppInstanceID == app.ID
		if !isOrigin && !isAppCall {
			continue
		}

		value, err := BuildWorkflowResponseAppToolResult(app.ID, result)
		if err != nil {
			value = WorkflowResponseAppToolResult{
				AppInstanceID: app.ID,
				ToolCallID:    call.ID,
				ResultID:      result.ID,
				ToolName:      call.Name,
				IsError:       true,
				Error:         err.Error(),
				Content: []mcpServer.MCPContent{{
					Type: mcpServer.MCPContentTypeText,
					Text: err.Error(),
				}},
			}
		}
		output = append(output, value)
	}
	return output
}
