import type { Turn } from '@/appsdk/sessions/base';
import type { WorkflowActionDescriptor, WorkflowExecution } from '@/appsdk/sessions/workflow';
import { WorkflowActionKind, WorkflowActionOwner } from '@/appsdk/sessions/workflow';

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
	const actionFor = (owner: WorkflowActionOwner, kind: WorkflowActionKind, id: string) =>
		actions.find(
			action =>
				action.owner === owner &&
				action.kind === kind &&
				(owner !== WorkflowActionOwner.Execution || action.executionID === id) &&
				(owner !== WorkflowActionOwner.Turn || action.turnID === id)
		);
	const executionPause = execution
		? actionFor(
				WorkflowActionOwner.Execution,
				execution.controls.paused ? WorkflowActionKind.ResumeExecution : WorkflowActionKind.PauseExecution,
				execution.id
			)
		: undefined;
	const executionStop = execution
		? actionFor(WorkflowActionOwner.Execution, WorkflowActionKind.CancelExecution, execution.id)
		: undefined;
	const responsePause = turn
		? actionFor(
				WorkflowActionOwner.Turn,
				turn.controls.paused ? WorkflowActionKind.ResumeTurn : WorkflowActionKind.PauseTurn,
				turn.id
			)
		: undefined;
	const responseStop = turn ? actionFor(WorkflowActionOwner.Turn, WorkflowActionKind.CancelTurn, turn.id) : undefined;
	const stopping = execution ? execution.controls.cancellationRequested : turn?.controls.cancellationRequested === true;
	const primaryStop = execution ? executionStop : responseStop;
	const hasMoreControls = Boolean(
		executionPause || responsePause || (execution && responseStop) || (turn && showAutomation)
	);

	if (!primaryStop && !hasMoreControls && !stopping) {
		return null;
	}

	return (
		<div className="flex max-w-56 flex-col items-stretch gap-1 text-xs">
			{primaryStop ? (
				<button
					type="button"
					className="btn btn-neutral btn-sm rounded-xl"
					disabled={!primaryStop.available || stopping}
					title={
						primaryStop.disabledReason || (execution ? 'Stop this workflow and its owned work' : 'Stop this response')
					}
					onClick={execution ? onCancelExecution : onStopResponse}
				>
					{stopping ? 'Stopping' : 'Stop'}
				</button>
			) : stopping ? (
				<output className="text-base-content/70" aria-live="polite">
					Stopping
				</output>
			) : null}

			{hasMoreControls ? (
				<details className="bg-base-200/95 rounded-xl p-2">
					<summary className="cursor-pointer text-center">More controls</summary>
					<div className="mt-2 space-y-2">
						{executionPause ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs w-full rounded-lg"
								disabled={!executionPause.available}
								title={executionPause.disabledReason || 'Changes scheduling. Work already running can continue.'}
								onClick={onToggleWorkflowPause}
							>
								{execution?.controls.paused ? 'Resume workflow scheduling' : 'Pause workflow scheduling'}
							</button>
						) : null}
						{responsePause ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs w-full rounded-lg"
								disabled={!responsePause.available}
								title={responsePause.disabledReason}
								onClick={onToggleResponsePause}
							>
								{turn?.controls.paused ? 'Resume response' : 'Pause response'}
							</button>
						) : null}
						{execution && responseStop ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs w-full rounded-lg"
								disabled={!responseStop.available || turn?.controls.cancellationRequested}
								title={responseStop.disabledReason}
								onClick={onStopResponse}
							>
								Stop current response only
							</button>
						) : null}
						{turn && showAutomation ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs w-full rounded-lg"
								disabled={stopping}
								aria-pressed={automationHeld}
								onClick={onToggleAutomation}
							>
								{automationHeld ? 'Resume automatic tools and continuation' : 'Hold automatic tools and continuation'}
							</button>
						) : null}
					</div>
				</details>
			) : null}
		</div>
	);
}
