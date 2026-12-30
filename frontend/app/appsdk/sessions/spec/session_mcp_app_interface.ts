import type { MCPReadResourceResponseBody } from '@/appsdk/mcps/spec/mcp';

import type {
	ExecuteWorkflowResponseAppToolCommand,
	OpenWorkflowResponseAppViewCommand,
	ReadWorkflowResponseAppResourceRequest,
	ReadWorkflowResponseAppToolResultRequest,
	StageWorkflowResponseAppContextCommand,
	WorkflowResponseAppToolResult,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/spec/workflow';

/**
 * MCP App operations use Workflow response identities.
 * Base Turn IDs and private App routes do not cross this application boundary.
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
}
