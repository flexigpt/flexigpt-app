import { FiPlay, FiRefreshCw, FiTerminal, FiTool, FiX } from 'react-icons/fi';

import type { UIToolCall, UIToolOutput } from '@/appsdk/tools/ui_tool';
import { SessionToolCallState } from '@/appsdk/sessions/base_tool';
import { UIToolCallStatus } from '@/appsdk/tools/ui_tool';
import { humanizeWorkflowState } from '@/chats/workflowsession/conversation_labels';
import { workflowToolApprovalKey } from '@/chats/workflowsession/manual_action_plan';

interface SessionToolActivityChipsProps {
	runtimeCalls: UIToolCall[];
	runtimeOutputs: UIToolOutput[];
	draftOutputs: UIToolOutput[];
	onRunCall: (call: UIToolCall) => void;
	onRetryCall: (call: UIToolCall) => void;
	onSkipCall: (call: UIToolCall) => void;
	onUseError: (call: UIToolCall) => void;
	onInspectCall: (call: UIToolCall) => void;
	onInspectOutput: (output: UIToolOutput) => void;
	onRemoveDraftOutput: (output: UIToolOutput) => void;
	approvalCallKeys?: ReadonlySet<string>;
	onRequestApproval?: (call: UIToolCall) => void;
}

function callMatchesOutput(call: UIToolCall, output: UIToolOutput): boolean {
	return output.callID === call.id || output.callID === call.callID;
}

function toolCallLabel(call: UIToolCall): string {
	return call.displayName?.trim() || 'Tool';
}

function RuntimeToolCallChip({
	call,
	onRun,
	onRetry,
	onSkip,
	onUseError,
	onInspect,
	requiresApproval,
	onRequestApproval,
}: {
	call: UIToolCall;
	onRun: () => void;
	onRetry: () => void;
	onSkip: () => void;
	onUseError: () => void;
	onInspect: () => void;
	requiresApproval: boolean;
	onRequestApproval?: () => void;
}) {
	const label = toolCallLabel(call);
	const isRunning = call.status === UIToolCallStatus.Running;
	const isFailed = call.status === UIToolCallStatus.Failed;
	const actions = call.sessionActions;
	const preparingAction =
		!requiresApproval &&
		!actions?.canExecute &&
		!actions?.canRetry &&
		!actions?.canSkip &&
		!actions?.canUseError &&
		[
			SessionToolCallState.Proposed,
			SessionToolCallState.Pending,
			SessionToolCallState.EvaluationQueued,
			SessionToolCallState.Evaluating,
		].includes(call.sessionState ?? SessionToolCallState.Proposed);

	return (
		<div
			className="bg-base-200 hover:bg-base-300/80 text-base-content flex h-7 shrink-0 items-center gap-1 rounded-2xl px-2 text-xs"
			data-editor-session-tool-call
		>
			<button
				type="button"
				className="flex min-w-0 items-center gap-2 rounded-lg text-left outline-offset-2"
				onClick={onInspect}
				aria-label={`Inspect Tool call: ${label}`}
				title={`Tool call: ${label}`}
			>
				{isRunning ? (
					<span className="loading loading-spinner loading-xs text-info shrink-0" aria-label="Running Tool call" />
				) : (
					<FiTerminal size={14} className={isFailed ? 'text-error shrink-0' : 'shrink-0'} />
				)}
				<span className="max-w-64 truncate">{label}</span>
			</button>
			<span className={`px-1 text-[11px] ${isFailed ? 'text-error' : 'text-base-content/60'}`} title={actions?.reason}>
				{preparingAction ? 'Preparing action…' : humanizeWorkflowState(call.sessionState ?? call.status)}
			</span>
			{requiresApproval && onRequestApproval ? (
				<>
					<button
						type="button"
						className="btn btn-ghost btn-xs text-warning rounded-lg"
						onClick={onRequestApproval}
						aria-label={`Review approval for Tool call: ${label}`}
						title="Review allowed approval and denial choices. Do not request execution."
					>
						Review approval
					</button>
					<button
						type="button"
						className="btn btn-ghost btn-xs text-primary rounded-lg"
						onClick={onRun}
						aria-label={`Approve and run Tool call: ${label}`}
					>
						Approve &amp; run
					</button>
				</>
			) : actions?.canExecute ? (
				<button
					type="button"
					className="btn btn-ghost btn-xs text-primary gap-1 rounded-lg px-1 shadow-none"
					onClick={onRun}
					aria-label={`Run Tool call: ${label}`}
				>
					<FiPlay size={13} />
					Run
				</button>
			) : null}
			{actions?.canRetry ? (
				<button
					type="button"
					className="btn btn-ghost btn-xs text-warning gap-1 rounded-lg px-1 shadow-none"
					onClick={onRetry}
					aria-label={`Retry Tool call: ${label}`}
				>
					<FiRefreshCw size={13} />
					Retry
				</button>
			) : null}
			{actions?.canSkip ? (
				<button
					type="button"
					className="btn btn-ghost btn-xs text-error gap-1 rounded-lg px-1 shadow-none"
					onClick={onSkip}
					title="Skip Tool call"
					aria-label={`Skip Tool call: ${label}`}
				>
					<FiX size={13} />
					Skip
				</button>
			) : null}
			{actions?.canUseError ? (
				<button
					type="button"
					className="btn btn-ghost btn-xs text-error gap-1 rounded-lg px-1 shadow-none"
					onClick={onUseError}
					title="Submit the Tool failure as an error result"
					aria-label={`Use Tool failure as error: ${label}`}
				>
					<FiX size={13} />
					Use error
				</button>
			) : null}
		</div>
	);
}

function ToolOutputChip({
	output,
	runtimeOwned,
	onInspect,
	onRemove,
}: {
	output: UIToolOutput;
	runtimeOwned: boolean;
	onInspect: () => void;
	onRemove?: () => void;
}) {
	const label = output.summary || `Result: ${output.displayName?.trim() || 'Tool'}`;
	const status = output.isUncertain
		? 'Unconfirmed outcome'
		: output.isSkipped
			? 'Skipped'
			: output.isError
				? 'Error result'
				: 'Result';

	return (
		<div
			className="bg-base-200 hover:bg-base-300/80 text-base-content flex h-7 shrink-0 items-center gap-1 rounded-2xl px-2 text-xs"
			data-editor-tool-output={runtimeOwned ? 'session' : 'draft'}
		>
			<button
				type="button"
				className="flex min-w-0 items-center gap-2 rounded-lg text-left outline-offset-2"
				onClick={onInspect}
				aria-label={`Inspect Tool result: ${label}`}
				title={label}
			>
				<FiTool
					size={14}
					className={`shrink-0 ${
						output.isSkipped ? 'text-warning' : output.isError ? 'text-error' : 'text-base-content/70'
					}`}
				/>
				<span className="max-w-64 truncate">{label}</span>
			</button>
			<span className="text-base-content/60 px-1 text-[11px]">{status}</span>
			{onRemove ? (
				<button
					type="button"
					className="btn btn-ghost btn-xs text-error shrink-0 rounded-lg px-1 shadow-none"
					onClick={onRemove}
					title="Remove carried Tool result"
					aria-label={`Remove carried Tool result: ${label}`}
				>
					<FiX size={14} />
				</button>
			) : null}
		</div>
	);
}

/**
 * Active Session Tool controls and Tool-result inspection live in the
 * Composer. Message rows remain historical/read-only inspection surfaces.
 */
export function SessionToolActivityChips({
	runtimeCalls,
	runtimeOutputs,
	draftOutputs,
	onRunCall,
	onRetryCall,
	onSkipCall,
	onUseError,
	onInspectCall,
	onInspectOutput,
	onRemoveDraftOutput,
	approvalCallKeys,
	onRequestApproval,
}: SessionToolActivityChipsProps) {
	const visibleRuntimeCalls = runtimeCalls.filter(call => {
		if (
			call.responseTarget !== undefined &&
			approvalCallKeys?.has(workflowToolApprovalKey(call.responseTarget, call.id))
		) {
			return true;
		}
		if (call.status !== UIToolCallStatus.Succeeded) {
			return true;
		}

		return !runtimeOutputs.some(output => callMatchesOutput(call, output));
	});
	// A carried result and the same selected runtime result must not appear
	// twice during a snapshot/edit transition.
	const runtimeOutputIDs = new Set(runtimeOutputs.map(output => output.id));
	const visibleDraftOutputs = draftOutputs.filter(output => !runtimeOutputIDs.has(output.id));

	if (visibleRuntimeCalls.length === 0 && runtimeOutputs.length === 0 && visibleDraftOutputs.length === 0) {
		return null;
	}

	return (
		<>
			{visibleRuntimeCalls.map(call => (
				<RuntimeToolCallChip
					key={call.responseTarget ? workflowToolApprovalKey(call.responseTarget, call.id) : `session-call:${call.id}`}
					call={call}
					onRun={() => {
						onRunCall(call);
					}}
					onRetry={() => {
						onRetryCall(call);
					}}
					onSkip={() => {
						onSkipCall(call);
					}}
					onUseError={() => {
						onUseError(call);
					}}
					onInspect={() => {
						onInspectCall(call);
					}}
					requiresApproval={
						call.responseTarget !== undefined &&
						(approvalCallKeys?.has(workflowToolApprovalKey(call.responseTarget, call.id)) ?? false)
					}
					onRequestApproval={
						call.responseTarget !== undefined &&
						approvalCallKeys?.has(workflowToolApprovalKey(call.responseTarget, call.id))
							? () => {
									onRequestApproval?.(call);
								}
							: undefined
					}
				/>
			))}

			{runtimeOutputs.map(output => (
				<ToolOutputChip
					key={
						output.responseTarget
							? `session-output:${workflowToolApprovalKey(output.responseTarget, output.id)}`
							: `session-output:${output.id}`
					}
					output={output}
					runtimeOwned={true}
					onInspect={() => {
						onInspectOutput(output);
					}}
				/>
			))}

			{visibleDraftOutputs.map(output => (
				<ToolOutputChip
					key={`draft-output:${output.id}`}
					output={output}
					runtimeOwned={false}
					onInspect={() => {
						onInspectOutput(output);
					}}
					onRemove={() => {
						onRemoveDraftOutput(output);
					}}
				/>
			))}
		</>
	);
}
