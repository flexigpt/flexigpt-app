import type { MCPReadResourceResponseBody } from '@/appsdk/mcps/mcp';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/appsdk/sessions/base_mcp';
import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';
import type {
	ExecuteWorkflowResponseAppToolCommand,
	OpenWorkflowResponseAppViewCommand,
	ReadWorkflowResponseAppResourceRequest,
	ReadWorkflowResponseAppToolResultRequest,
	StageWorkflowResponseAppContextCommand,
	WorkflowResponseAppToolResult,
} from '@/appsdk/sessions/workflow_response';

/**
 * Provides Session-scoped MCP App view, Tool, resource, and context
 * operations.
 */
export interface IMCPAppSessionAPI {
	openWorkflowResponseAppView(command: OpenWorkflowResponseAppViewCommand): Promise<WorkflowSessionCommandReceipt>;

	executeWorkflowResponseAppTool(
		command: ExecuteWorkflowResponseAppToolCommand
	): Promise<WorkflowSessionCommandReceipt>;

	stageWorkflowResponseAppContext(
		command: StageWorkflowResponseAppContextCommand
	): Promise<WorkflowSessionCommandReceipt>;

	readWorkflowResponseAppResource(
		request: ReadWorkflowResponseAppResourceRequest
	): Promise<MCPReadResourceResponseBody>;

	readWorkflowResponseAppToolResult(
		request: ReadWorkflowResponseAppToolResultRequest
	): Promise<WorkflowResponseAppToolResult>;

	openAppView(command: MCPAppOpenViewCommand): Promise<WorkflowSessionCommandReceipt>;

	executeAppTool(command: MCPAppExecuteToolCommand): Promise<WorkflowSessionCommandReceipt>;

	stageAppContext(command: MCPAppStageContextCommand): Promise<WorkflowSessionCommandReceipt>;

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult>;
}
