import { useState } from 'react';

import { workflowSessionAppAPI as api } from '@/appsdk/app/spec/appapi';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';

import { SessionAutomationHoldScope, SessionTurnState, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import {
	WorkflowActionKind,
	WorkflowExecutionState,
	WorkflowResponseControlKind,
} from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { scopedRuntimeActions } from '@/appsdk/sessions/lib/runtime_action_scope';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { controlRuntimeResponse } from '@/appsdk/sessions/lib/runtime_commands';
import {
	foregroundOwner,
	runtimeExecutionIsActive,
	runtimeResponseActions,
	runtimeResponseTarget,
	selectedRuntimeResponse,
} from '@/appsdk/sessions/lib/runtime_presentation';
import { useSessionRuntimeSnapshot } from '@/appsdk/sessions/lib/session_runtime_store';
import { WorkflowRuntimeControls } from '@/appsdk/sessions/components/runtime/workflow_runtime_controls';

interface ForegroundRuntimeControlsProps {
	store: SessionRuntimeStore;
	owner: string;
	active: boolean;
	label: string;
	onError: (cause: unknown) => void;
}

export function ForegroundRuntimeControls({ store, owner, active, label, onError }: ForegroundRuntimeControlsProps) {
	const view = useSessionRuntimeSnapshot(store);
	const executionID = foregroundOwner(view);
	const execution = view.executions.find(item => item.executionID === executionID);
	const response = selectedRuntimeResponse(view);

	const [stop, setStop] = useState<{
		executionID: string;
		workItemID?: string;
	}>();

	const executionActions = execution ? scopedRuntimeActions(view, execution.executionID) : [];
	const actions = response ? runtimeResponseActions(view, response) : [];

	const current = () => {
		const latest = store.getSnapshot();

		if (
			!active ||
			!latest.hydrated ||
			latest.owner !== owner ||
			latest.needsResync ||
			latest.closing ||
			latest.readState !== UnifiedSessionReadState.Available ||
			foregroundOwner(latest) !== executionID
		) {
			throw new Error('The active response changed.');
		}

		return latest;
	};

	const run = (operation: () => Promise<unknown>) => {
		void Promise.resolve().then(operation).catch(onError);
	};

	const executionCommand = async (
		kind: WorkflowActionKind.CancelExecution | WorkflowActionKind.PauseExecution | WorkflowActionKind.ResumeExecution
	) => {
		const latest = current();

		if (!executionID) {
			throw new Error('There is no active execution.');
		}

		const target = store.getExecution(executionID);

		if (
			!target ||
			!runtimeExecutionIsActive(target) ||
			!scopedRuntimeActions(latest, executionID).some(
				action => action.kind === kind && action.available && !action.workItemID
			)
		) {
			throw new Error('This execution action is no longer available.');
		}

		return runRuntimeCommand(
			store.sessionID,
			JSON.stringify([kind, executionID]),
			id => ({
				meta: {
					id,
					expectedExecutionRevision: target.revision,
				},
				sessionID: store.sessionID,
				executionID,
			}),
			command =>
				kind === WorkflowActionKind.CancelExecution
					? api.cancelExecution(command)
					: kind === WorkflowActionKind.PauseExecution
						? api.pauseExecution(command)
						: api.resumeExecution(command),
			label
		);
	};

	const responseCommand = async (kind: WorkflowResponseControlKind, enabled?: boolean) => {
		const latest = current();

		if (!response) {
			throw new Error('There is no active response.');
		}

		const currentResponse = store.getResponse(response.executionID, response.workItemID);

		if (!currentResponse || currentResponse.revision !== response.revision) {
			throw new Error('The response action changed.');
		}

		if (kind !== WorkflowResponseControlKind.SetAutomationHold) {
			const actionKind =
				kind === WorkflowResponseControlKind.Cancel
					? WorkflowActionKind.CancelTurn
					: kind === WorkflowResponseControlKind.Pause
						? WorkflowActionKind.PauseTurn
						: WorkflowActionKind.ResumeTurn;

			if (
				!runtimeResponseActions(latest, currentResponse).some(action => action.kind === actionKind && action.available)
			) {
				throw new Error('The selected response action is unavailable.');
			}
		} else if (
			enabled
				? !currentResponse.automation?.canHoldAutomaticFollowUp
				: !currentResponse.automation?.canResumeAutomaticFollowUp
		) {
			throw new Error('The automation setting is unavailable.');
		}

		return controlRuntimeResponse(
			store,
			runtimeResponseTarget(store.sessionID, currentResponse),
			kind,
			enabled === undefined
				? {}
				: {
						continuationHold: true,
						enabled,
						...(enabled ? { holdScope: SessionAutomationHoldScope.OneBatch } : {}),
					}
		);
	};

	if (!active || !executionID) {
		return null;
	}

	const controls = {
		execution,
		response,
		actions,
		executionActions,
		disabled: Boolean(view.needsResync || view.closing || view.owner !== owner),
		onCancelExecution: () => {
			setStop({ executionID });
		},
		onStopResponse: () => {
			if (response) {
				setStop({
					executionID,
					workItemID: response.workItemID,
				});
			}
		},
		onToggleWorkflowPause: () => {
			run(() =>
				executionCommand(
					execution?.state === WorkflowExecutionState.Paused
						? WorkflowActionKind.ResumeExecution
						: WorkflowActionKind.PauseExecution
				)
			);
		},
		onToggleResponsePause: () => {
			run(() =>
				responseCommand(
					response?.state === SessionTurnState.Paused
						? WorkflowResponseControlKind.Resume
						: WorkflowResponseControlKind.Pause
				)
			);
		},
		onHoldAutomation: () => {
			run(() => responseCommand(WorkflowResponseControlKind.SetAutomationHold, true));
		},
		onResumeAutomation: () => {
			run(() => responseCommand(WorkflowResponseControlKind.SetAutomationHold, false));
		},
	};

	return (
		<>
			<WorkflowRuntimeControls {...controls} group="workflow" />
			<WorkflowRuntimeControls {...controls} />

			<ModalConfirmDialog
				isOpen={Boolean(
					stop && stop.executionID === executionID && (!stop.workItemID || stop.workItemID === response?.workItemID)
				)}
				title={`Stop ${label}?`}
				message="Previously completed work will be kept."
				confirmTone="error"
				confirmLabel="Stop"
				onClose={() => {
					setStop(undefined);
				}}
				onConfirm={async () => {
					if (!stop || stop.executionID !== executionID) {
						throw new Error('The execution changed.');
					}

					if (stop.workItemID) {
						if (stop.workItemID !== response?.workItemID) {
							throw new Error('The response changed.');
						}

						await responseCommand(WorkflowResponseControlKind.Cancel);
						return;
					}

					await executionCommand(WorkflowActionKind.CancelExecution);
				}}
			/>
		</>
	);
}
