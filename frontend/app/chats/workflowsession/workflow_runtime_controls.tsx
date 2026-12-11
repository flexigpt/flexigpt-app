import type { Turn } from '@/spec/session/base';
import type { WorkflowActionDescriptor, WorkflowExecution } from '@/spec/session/workflow';
import { SessionOperationState } from '@/spec/session/base';
import { WorkflowActionKind, WorkflowActionOwner } from '@/spec/session/workflow';

interface WorkflowRuntimeControlsProps {
	execution?: WorkflowExecution;
	turn?: Turn;
	actions: readonly WorkflowActionDescriptor[];
	showAutomation: boolean;
	automationHeld: boolean;
	onToggleWorkflowPause: () => void;
	onCancelExecution: () => void;
	onToggleResponsePause: () => void;
	onStopResponse: () => void;
	onToggleAutomation: () => void;
}

export function WorkflowRuntimeControls({
	execution,
	turn,
	actions,
	showAutomation,
	automationHeld,
	onToggleWorkflowPause,
	onCancelExecution,
	onToggleResponsePause,
	onStopResponse,
	onToggleAutomation,
}: WorkflowRuntimeControlsProps) {
	const actionFor = (owner: WorkflowActionOwner, kind: WorkflowActionKind, id?: string) =>
		actions.find(
			action =>
				action.owner === owner &&
				action.kind === kind &&
				(owner !== WorkflowActionOwner.Execution || action.executionID === id) &&
				(owner !== WorkflowActionOwner.Turn || action.turnID === id)
		);
	const executionPauseAction = execution
		? actionFor(
				WorkflowActionOwner.Execution,
				execution.controls.paused ? WorkflowActionKind.ResumeExecution : WorkflowActionKind.PauseExecution,
				execution.id
			)
		: undefined;
	const executionCancelAction = execution
		? actionFor(WorkflowActionOwner.Execution, WorkflowActionKind.CancelExecution, execution.id)
		: undefined;
	const turnPauseAction = turn
		? actionFor(
				WorkflowActionOwner.Turn,
				turn.controls.paused ? WorkflowActionKind.ResumeTurn : WorkflowActionKind.PauseTurn,
				turn.id
			)
		: undefined;
	const turnCancelAction = turn
		? actionFor(WorkflowActionOwner.Turn, WorkflowActionKind.CancelTurn, turn.id)
		: undefined;
	const responseRunning =
		turn?.modelOperations?.some(
			operation =>
				operation.state === SessionOperationState.Queued ||
				operation.state === SessionOperationState.Preparing ||
				operation.state === SessionOperationState.Running
		) ?? false;
	const executionCancelling = execution?.controls.cancellationRequested === true;
	const responseCancelling = turn?.controls.cancellationRequested === true;

	return (
		<div className="flex max-w-56 flex-col items-stretch gap-2">
			{execution ? (
				<section className="bg-base-200/95 space-y-1 rounded-xl p-2 text-xs" aria-label="Execution controls">
					<div className="font-medium">Workflow scheduling</div>
					{execution.controls.paused && responseRunning ? (
						<output className="text-base-content/70 block">Scheduling paused. The current response continues.</output>
					) : null}
					{executionPauseAction ? (
						<button
							type="button"
							className="btn btn-neutral btn-xs w-full rounded-lg"
							disabled={!executionPauseAction.available}
							title={executionPauseAction.disabledReason}
							onClick={onToggleWorkflowPause}
						>
							{execution.controls.paused ? 'Resume workflow' : 'Pause workflow'}
						</button>
					) : null}
					{executionCancelAction ? (
						<button
							type="button"
							className="btn btn-neutral btn-xs w-full rounded-lg"
							disabled={!executionCancelAction.available || executionCancelling}
							title={executionCancelAction.disabledReason}
							onClick={onCancelExecution}
						>
							{executionCancelling ? 'Execution cancellation requested' : 'Cancel execution'}
						</button>
					) : null}
					<div className="text-base-content/60">Cancellation scope: whole execution</div>
				</section>
			) : null}

			{turn ? (
				<section className="bg-base-200/95 space-y-1 rounded-xl p-2 text-xs" aria-label="Response controls">
					<div className="font-medium">Current response</div>
					{turnPauseAction ? (
						<button
							type="button"
							className="btn btn-neutral btn-xs w-full rounded-lg"
							disabled={!turnPauseAction.available}
							title={turnPauseAction.disabledReason}
							onClick={onToggleResponsePause}
						>
							{turn.controls.paused ? 'Resume response' : 'Pause response'}
						</button>
					) : null}
					{turnCancelAction ? (
						<button
							type="button"
							className="btn btn-neutral btn-xs w-full rounded-lg"
							disabled={!turnCancelAction.available || responseCancelling}
							title={turnCancelAction.disabledReason}
							onClick={onStopResponse}
						>
							{responseCancelling ? 'Response cancellation requested' : 'Stop response'}
						</button>
					) : null}
					{showAutomation ? (
						<button
							type="button"
							className="btn btn-neutral btn-xs w-full rounded-lg"
							disabled={responseCancelling}
							aria-pressed={automationHeld}
							onClick={onToggleAutomation}
						>
							{automationHeld ? 'Resume response automation' : 'Hold response automation'}
						</button>
					) : null}
					<div className="text-base-content/60">Scope: current response only</div>
				</section>
			) : null}
		</div>
	);
}
