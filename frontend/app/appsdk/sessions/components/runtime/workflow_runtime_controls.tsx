import type { ButtonHTMLAttributes } from 'react';
import { LuGitBranch, LuPause, LuPlay, LuSquare, LuZap, LuZapOff } from 'react-icons/lu';

import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type {
	WorkflowActionDescriptor,
	WorkflowExecutionPresentation,
	WorkflowResponsePresentation,
} from '@/appsdk/sessions/spec/workflow';
import { SessionTurnState } from '@/appsdk/sessions/spec/base';
import { WorkflowActionKind, WorkflowExecutionState } from '@/appsdk/sessions/spec/workflow';
import { runtimeExecutionIsActive, runtimeResponseIsActive } from '@/appsdk/sessions/lib/runtime_presentation';

const conversationActionButtonClasses =
	'group/workflow-action inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40';
export const conversationUtilityActionButtonClasses =
	'btn btn-sm btn-circle btn-ghost size-9 min-h-9 min-w-9 shrink-0 p-0 shadow-none hover:bg-base-300 disabled:cursor-not-allowed';

interface ConversationActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	label: string;
	tooltip?: string;
}

export function ConversationActionButton({
	label,
	tooltip = label,
	className = '',
	children,
	...props
}: ConversationActionButtonProps) {
	return (
		<HoverTip content={tooltip} placement="top" wrapperElement="div" wrapperClassName="inline-flex shrink-0">
			<button {...props} type="button" className={`${conversationActionButtonClasses} ${className}`} aria-label={label}>
				<span
					aria-hidden="true"
					className="bg-neutral text-neutral-content group-enabled/workflow-action:group-hover/workflow-action:bg-neutral/85 inline-flex size-[36px] shrink-0 items-center justify-center rounded-full transition-colors motion-reduce:transition-none"
				>
					{children}
				</span>
			</button>
		</HoverTip>
	);
}

interface WorkflowRuntimeControlsProps {
	group?: 'workflow' | 'execution';
	disabled?: boolean;
	execution?: WorkflowExecutionPresentation;
	response?: WorkflowResponsePresentation;
	actions: readonly WorkflowActionDescriptor[];
	executionActions: readonly WorkflowActionDescriptor[];
	onToggleWorkflowPause: () => void;
	onCancelExecution: () => void;
	onToggleResponsePause: () => void;
	onStopResponse: () => void;
	onHoldAutomation: () => void;
	onResumeAutomation: () => void;
}

export function WorkflowRuntimeControls({
	group = 'execution',
	disabled = false,
	execution,
	response,
	actions,
	executionActions,
	onToggleWorkflowPause,
	onCancelExecution,
	onToggleResponsePause,
	onStopResponse,
	onHoldAutomation,
	onResumeAutomation,
}: WorkflowRuntimeControlsProps) {
	const executionPaused = execution?.state === WorkflowExecutionState.Paused;
	const responsePaused = response?.state === SessionTurnState.Paused;
	const executionActive = runtimeExecutionIsActive(execution);
	const responseActive = runtimeResponseIsActive(response);
	const stopping = executionActive
		? execution?.state === WorkflowExecutionState.Cancelling
		: response?.state === SessionTurnState.Cancelling;

	const executionAction = (kind: WorkflowActionKind) =>
		executionActions.find(action => action.kind === kind && !action.workItemID);
	const responseAction = (kind: WorkflowActionKind) =>
		actions.findLast(
			action =>
				action.kind === kind &&
				(!action.executionID || action.executionID === response?.executionID) &&
				(!action.workItemID || action.workItemID === response?.workItemID)
		);

	const pauseExecution = executionAction(
		executionPaused ? WorkflowActionKind.ResumeExecution : WorkflowActionKind.PauseExecution
	);
	const pauseResponse = responseAction(responsePaused ? WorkflowActionKind.ResumeTurn : WorkflowActionKind.PauseTurn);
	const stop = executionActive
		? executionAction(WorkflowActionKind.CancelExecution)
		: responseAction(WorkflowActionKind.CancelTurn);
	const canToggleWorkflowPause = !disabled && executionActive && pauseExecution?.available === true;
	const canStop = !disabled && !stopping && (executionActive || responseActive) && stop?.available === true;
	const canToggleResponsePause =
		!disabled &&
		responseActive &&
		pauseResponse?.available === true &&
		(responsePaused || response?.state === SessionTurnState.Running || response?.state === SessionTurnState.Queued);
	const canHoldAutomaticFollowUp =
		!disabled && !stopping && responseActive && response?.automation?.canHoldAutomaticFollowUp === true;
	const canResumeAutomaticFollowUp =
		!disabled && !stopping && responseActive && response?.automation?.canResumeAutomaticFollowUp === true;

	if (group === 'workflow') {
		if (!canToggleWorkflowPause) {
			return null;
		}

		return (
			<ConversationActionButton
				label={executionPaused ? 'Resume workflow scheduling' : 'Pause workflow scheduling'}
				tooltip="Pause or resume future workflow steps."
				onClick={onToggleWorkflowPause}
				aria-pressed={executionPaused}
			>
				{executionPaused ? <LuPlay /> : <LuGitBranch />}
			</ConversationActionButton>
		);
	}

	if (!canStop && !canToggleResponsePause && !canHoldAutomaticFollowUp && !canResumeAutomaticFollowUp) {
		return null;
	}

	return (
		<>
			{canStop ? (
				<ConversationActionButton
					label={executionActive ? 'Stop workflow execution' : 'Stop response'}
					onClick={executionActive ? onCancelExecution : onStopResponse}
				>
					<LuSquare />
				</ConversationActionButton>
			) : null}
			{canToggleResponsePause ? (
				<ConversationActionButton
					label={responsePaused ? 'Resume response' : 'Pause response'}
					onClick={onToggleResponsePause}
					aria-pressed={responsePaused}
				>
					{responsePaused ? <LuPlay /> : <LuPause />}
				</ConversationActionButton>
			) : null}
			{canHoldAutomaticFollowUp ? (
				<ConversationActionButton label="Hold automatic follow-up for one batch" onClick={onHoldAutomation}>
					<LuZapOff />
				</ConversationActionButton>
			) : null}
			{canResumeAutomaticFollowUp ? (
				<ConversationActionButton label="Resume automatic follow-up" onClick={onResumeAutomation}>
					<LuZap />
				</ConversationActionButton>
			) : null}
		</>
	);
}
