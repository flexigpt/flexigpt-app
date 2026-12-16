import type { ButtonHTMLAttributes } from 'react';
import { FiGitBranch, FiPause, FiPlay, FiSquare, FiZap, FiZapOff } from 'react-icons/fi';

import { HoverTip } from '@/components/hover_tip';

import type { Turn } from '@/appsdk/sessions/base';
import type { WorkflowActionDescriptor, WorkflowExecution } from '@/appsdk/sessions/workflow';
import { WorkflowActionKind, WorkflowActionOwner } from '@/appsdk/sessions/workflow';
import { sessionTurnIsActive } from '@/chats/workflowsession/conversation_projection';
import { workflowExecutionIsActive } from '@/chats/workflowsession/workflow_lifecycle';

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
	group = 'execution',
	disabled = false,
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
	const executionActive = workflowExecutionIsActive(execution);
	const turnActive = sessionTurnIsActive(turn);
	const stopping = executionActive
		? execution?.controls.cancellationRequested === true
		: turn?.controls.cancellationRequested === true;
	const primaryStop = executionActive ? executionStop : responseStop;
	const stopLabel = stopping ? 'Stopping current work' : executionActive ? 'Stop workflow execution' : 'Stop response';
	const workflowPauseLabel = execution?.controls.paused ? 'Resume workflow scheduling' : 'Pause workflow scheduling';
	const responsePauseLabel = turn?.controls.paused ? 'Resume response' : 'Pause response';
	const automationLabel = automationHeld ? 'Resume automatic follow-up' : 'Hold automatic follow-up for one batch';

	if (group === 'workflow') {
		return (
			<ConversationActionButton
				label={workflowPauseLabel}
				tooltip={
					executionPause?.disabledReason ??
					`${workflowPauseLabel}. This affects future Workflow scheduling only. Active responses and external operations can continue.`
				}
				disabled={disabled || !executionActive || executionPause?.available !== true}
				onClick={onToggleWorkflowPause}
				aria-pressed={execution?.controls.paused === true}
			>
				{execution?.controls.paused ? <FiPlay size={20} /> : <FiGitBranch size={20} />}
			</ConversationActionButton>
		);
	}

	return (
		<div className="flex shrink-0 flex-col items-center gap-1">
			<ConversationActionButton
				label={stopLabel}
				tooltip={primaryStop?.disabledReason ?? stopLabel}
				disabled={disabled || primaryStop?.available !== true || stopping}
				onClick={executionActive ? onCancelExecution : onStopResponse}
				aria-busy={stopping}
			>
				<FiSquare size={20} />
			</ConversationActionButton>

			<ConversationActionButton
				label={responsePauseLabel}
				tooltip={
					responsePause?.disabledReason ??
					`${responsePauseLabel}. This affects the current response only and does not pause Workflow scheduling.`
				}
				disabled={disabled || !turnActive || responsePause?.available !== true}
				onClick={onToggleResponsePause}
				aria-pressed={turn?.controls.paused === true}
			>
				{turn?.controls.paused ? <FiPlay size={20} /> : <FiPause size={20} />}
			</ConversationActionButton>

			{showAutomation ? (
				<ConversationActionButton
					label={automationLabel}
					tooltip={`${automationLabel}. This does not pause the active response or Workflow scheduler.`}
					disabled={disabled || !turnActive || stopping || turn?.controls.cancellationRequested === true}
					aria-pressed={automationHeld}
					onClick={onToggleAutomation}
				>
					{automationHeld ? <FiZapOff size={20} /> : <FiZap size={20} />}
				</ConversationActionButton>
			) : null}
		</div>
	);
}
