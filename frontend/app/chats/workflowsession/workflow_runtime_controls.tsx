import type { Turn } from '@/spec/session_base';
import type { WorkflowExecution } from '@/spec/session_workflow';
import { SessionOperationState } from '@/spec/session_base';

interface WorkflowRuntimeControlsProps {
	execution?: WorkflowExecution;
	turn?: Turn;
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
	showAutomation,
	automationHeld,
	onToggleWorkflowPause,
	onCancelExecution,
	onToggleResponsePause,
	onStopResponse,
	onToggleAutomation,
}: WorkflowRuntimeControlsProps) {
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
					<button
						type="button"
						className="btn btn-neutral btn-xs w-full rounded-lg"
						disabled={executionCancelling}
						onClick={onToggleWorkflowPause}
					>
						{execution.controls.paused ? 'Resume workflow' : 'Pause workflow'}
					</button>
					<button
						type="button"
						className="btn btn-neutral btn-xs w-full rounded-lg"
						disabled={executionCancelling}
						onClick={onCancelExecution}
					>
						{executionCancelling ? 'Execution cancellation requested' : 'Cancel execution'}
					</button>
					<div className="text-base-content/60">Cancellation scope: whole execution</div>
				</section>
			) : null}

			{turn ? (
				<section className="bg-base-200/95 space-y-1 rounded-xl p-2 text-xs" aria-label="Response controls">
					<div className="font-medium">Current response</div>
					<button
						type="button"
						className="btn btn-neutral btn-xs w-full rounded-lg"
						disabled={responseCancelling}
						onClick={onToggleResponsePause}
					>
						{turn.controls.paused ? 'Resume response' : 'Pause response'}
					</button>
					<button
						type="button"
						className="btn btn-neutral btn-xs w-full rounded-lg"
						disabled={responseCancelling}
						onClick={onStopResponse}
					>
						{responseCancelling ? 'Response cancellation requested' : 'Stop response'}
					</button>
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
