import type { MCPReadResourceResponseBody } from '@/appsdk/mcps/mcp';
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
