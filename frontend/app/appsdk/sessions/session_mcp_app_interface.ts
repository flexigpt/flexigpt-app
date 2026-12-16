import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/appsdk/sessions/base_mcp';
import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';

/**
 * Provides Session-scoped MCP App view, Tool, resource, and context
 * operations.
 */
export interface IMCPAppSessionAPI {
	openAppView(command: MCPAppOpenViewCommand): Promise<WorkflowSessionCommandReceipt>;

	executeAppTool(command: MCPAppExecuteToolCommand): Promise<WorkflowSessionCommandReceipt>;

	stageAppContext(command: MCPAppStageContextCommand): Promise<WorkflowSessionCommandReceipt>;

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult>;
}
