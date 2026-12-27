import type {
	DirectToolResponse,
	ExecuteDirectToolCommand,
	ResolveDirectToolWaitCommand,
} from '@/appsdk/sessions/spec/base_tool';

/**
 * Provides direct Tool execution and direct Tool wait resolution for an
 * application.
 */
export interface IDirectToolAppAPI {
	executeDirectTool(command: ExecuteDirectToolCommand): Promise<DirectToolResponse>;

	resolveDirectToolWait(command: ResolveDirectToolWaitCommand): Promise<DirectToolResponse>;
}
