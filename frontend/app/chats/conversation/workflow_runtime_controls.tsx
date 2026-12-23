import type { ButtonHTMLAttributes } from 'react';
import { FiGitBranch, FiPause, FiPlay, FiSquare, FiZap, FiZapOff } from 'react-icons/fi';

import { HoverTip } from '@/components/hover_tip';

import type { SessionRuntimeResponsePresentation } from '@/appsdk/sessions/session_runtime';
import type { WorkflowActionDescriptor, WorkflowExecutionPresentation } from '@/appsdk/sessions/workflow';
import { SessionTurnState } from '@/appsdk/sessions/base';
import { WorkflowActionKind, WorkflowExecutionState } from '@/appsdk/sessions/workflow';
import { runtimeExecutionIsActive, runtimeResponseIsActive } from '@/chats/workflowsession/runtime_presentation';

export const conversationActionButtonClasses =
	'btn btn-md btn-circle btn-neutral size-10 min-h-10 shrink-0 p-2 shadow-none disabled:cursor-not-allowed disabled:opacity-40';
export const conversationUtilityActionButtonClasses =
	'btn btn-sm btn-circle btn-ghost size-9 min-h-9 shrink-0 p-1 shadow-none hover:bg-base-100/80 disabled:cursor-not-allowed disabled:opacity-40';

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
		<HoverTip content={tooltip} placement="left" wrapperElement="div" wrapperClassName="inline-flex shrink-0">
			<button
				{...props}
				type="button"
				className={`${conversationActionButtonClasses} ${className}`}
				aria-label={label}
				title={tooltip}
			>
				{children}
			</button>
		</HoverTip>
	);
}

interface WorkflowRuntimeControlsProps {
	group?: 'workflow' | 'execution';
	disabled?: boolean;
	execution?: WorkflowExecutionPresentation;
	response?: SessionRuntimeResponsePresentation;
	actions: readonly WorkflowActionDescriptor[];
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
		execution?.actions.find(action => action.kind === kind && !action.workItemID);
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

	if (group === 'workflow') {
		return (
			<ConversationActionButton
				label={executionPaused ? 'Resume workflow scheduling' : 'Pause workflow scheduling'}
				tooltip={pauseExecution?.disabledReason ?? 'Affects future workflow scheduling only.'}
				disabled={disabled || !executionActive || pauseExecution?.available === false}
				onClick={onToggleWorkflowPause}
				aria-pressed={executionPaused}
			>
				{executionPaused ? <FiPlay size={20} /> : <FiGitBranch size={20} />}
			</ConversationActionButton>
		);
	}

	return (
		<div className="flex flex-col items-center gap-1">
			<ConversationActionButton
				label={stopping ? 'Stopping current work' : executionActive ? 'Stop workflow execution' : 'Stop response'}
				tooltip={stop?.disabledReason}
				disabled={disabled || (!executionActive && !responseActive) || stopping || stop?.available === false}
				onClick={executionActive ? onCancelExecution : onStopResponse}
				aria-busy={stopping}
			>
				<FiSquare size={20} />
			</ConversationActionButton>
			<ConversationActionButton
				label={responsePaused ? 'Resume response' : 'Pause response'}
				tooltip={pauseResponse?.disabledReason}
				disabled={disabled || !responseActive || pauseResponse?.available === false}
				onClick={onToggleResponsePause}
				aria-pressed={responsePaused}
			>
				{responsePaused ? <FiPlay size={20} /> : <FiPause size={20} />}
			</ConversationActionButton>
			{responseActive ? (
				<>
					<ConversationActionButton
						label="Hold automatic follow-up for one batch"
						disabled={disabled || stopping}
						onClick={onHoldAutomation}
					>
						<FiZapOff size={20} />
					</ConversationActionButton>
					<ConversationActionButton
						label="Resume automatic follow-up"
						disabled={disabled || stopping}
						onClick={onResumeAutomation}
					>
						<FiZap size={20} />
					</ConversationActionButton>
				</>
			) : null}
		</div>
	);
}
