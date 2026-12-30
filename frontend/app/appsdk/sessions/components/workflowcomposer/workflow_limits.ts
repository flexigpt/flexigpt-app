import type { TurnLimits } from '@/appsdk/sessions/spec/base';
import type { WorkflowExecutionBudget, WorkflowSubmissionLimits } from '@/appsdk/sessions/spec/workflow';

/**
 * Preserve omission at the application boundary. This function does not
 * validate or clamp values. The backend owns limit validation and narrowing.
 */
export function compactWorkflowSubmissionLimits(
	limits: WorkflowSubmissionLimits | undefined
): WorkflowSubmissionLimits | undefined {
	const sourceTurn = limits?.turn;
	const sourceExecution = limits?.execution;

	const turn: TurnLimits = {
		...(sourceTurn?.maxModelOperations === undefined ? {} : { maxModelOperations: sourceTurn.maxModelOperations }),
		...(sourceTurn?.maxToolAttempts === undefined ? {} : { maxToolAttempts: sourceTurn.maxToolAttempts }),
	};

	const execution: WorkflowExecutionBudget = {
		...(sourceExecution?.duration === undefined ? {} : { duration: sourceExecution.duration }),
		...(sourceExecution?.stepExecutions === undefined ? {} : { stepExecutions: sourceExecution.stepExecutions }),
		...(sourceExecution?.callAttempts === undefined ? {} : { callAttempts: sourceExecution.callAttempts }),
		...(sourceExecution?.workflowDepth === undefined ? {} : { workflowDepth: sourceExecution.workflowDepth }),
		...(sourceExecution?.concurrency === undefined ? {} : { concurrency: sourceExecution.concurrency }),
		...(sourceExecution?.modelTokens === undefined ? {} : { modelTokens: sourceExecution.modelTokens }),
		...(sourceExecution?.messageCount === undefined ? {} : { messageCount: sourceExecution.messageCount }),
		...(sourceExecution?.messageBytes === undefined ? {} : { messageBytes: sourceExecution.messageBytes }),
		...(sourceExecution?.eventCount === undefined ? {} : { eventCount: sourceExecution.eventCount }),
		...(sourceExecution?.eventBytes === undefined ? {} : { eventBytes: sourceExecution.eventBytes }),
		...(sourceExecution?.cleanupDuration === undefined ? {} : { cleanupDuration: sourceExecution.cleanupDuration }),
		...(sourceExecution?.cost === undefined ? {} : { cost: { ...sourceExecution.cost } }),
	};

	if (Object.keys(turn).length === 0 && Object.keys(execution).length === 0) {
		return undefined;
	}

	return {
		...(Object.keys(turn).length > 0 ? { turn } : {}),
		...(Object.keys(execution).length > 0 ? { execution } : {}),
	};
}
