import { memo, useCallback, useMemo } from 'react';

import type { Continuation, SessionConfiguration } from '@/spec/session/base';
import type { SessionID } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { UIToolCall, UIToolOutput } from '@/spec/session/ui_tool';
import type { WorkflowSelection } from '@/spec/session/workflow';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import { ComposerBox } from '@/chats/composer/composer_box';
import { workflowSelectionKey } from '@/chats/workflowsession/workflow_input';

function TabInputPaneInner(props: {
	tabId: string;
	tabID: string;
	sessionID?: SessionID;
	active: boolean;
	visible: boolean;
	isBusy: boolean;
	isGenerating: boolean;
	isHydrating: boolean;
	hasPendingAdmission: boolean;
	allowContinuationInput: boolean;
	continuationCanContinue: boolean;
	acceptedContinuation?: Continuation;
	isAdmissionClosed: boolean;
	editingMessageId: string | null;
	runtimeStateUpdatedAt?: string;
	onContinueAcceptedContinuation: () => void;
	setInputRef: (tabId: string) => (inst: ComposerBoxHandle | null) => void;
	shortcutConfig: ShortcutConfig;
	sendMessage: (
		tabId: string,
		payload: EditorSubmitPayload,
		options: UIModelOption
	) => Promise<SessionConfiguration | undefined>;
	sendContinuation: (
		tabId: string,
		payload: EditorSubmitPayload,
		options: UIModelOption
	) => Promise<SessionConfiguration | undefined>;
	cancelEditing: (tabId: string) => void;
	onSubmissionAccepted: (tabId: string) => void;
	showPendingToolControls: boolean;
	canContinueWithoutDraft: boolean;
	onExecutePendingTurnTools: (continueTurn: boolean) => void;
	sessionToolCalls: UIToolCall[];
	sessionToolOutputs: UIToolOutput[];
	onRunSessionToolCall: (call: UIToolCall) => void;
	onRetrySessionToolCall: (call: UIToolCall) => void;
	onSkipSessionToolCall: (call: UIToolCall) => void;
	stagedAppContextUpdateCount: number;
	onDiscardStagedAppContext: () => void;
	reviewItemCount: number;
	onOpenReview: () => void;
	workflowManualItems: WorkflowManualWorkItem[];
	onExecuteWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	onRetryWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	workflowSelection?: WorkflowSelection;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
}) {
	const {
		tabId,
		active,
		tabID,
		sessionID,
		visible,
		isBusy,
		isGenerating,
		isHydrating,
		hasPendingAdmission,
		allowContinuationInput,
		continuationCanContinue,
		acceptedContinuation,
		isAdmissionClosed,
		editingMessageId,
		onContinueAcceptedContinuation,
		setInputRef,
		shortcutConfig,
		sendMessage,
		sendContinuation,
		cancelEditing,
		onSubmissionAccepted,
		showPendingToolControls,
		canContinueWithoutDraft,
		onExecutePendingTurnTools,
		sessionToolCalls,
		sessionToolOutputs,
		onRunSessionToolCall,
		onRetrySessionToolCall,
		onSkipSessionToolCall,
		stagedAppContextUpdateCount,
		onDiscardStagedAppContext,
		reviewItemCount,
		onOpenReview,
		workflowManualItems,
		onExecuteWorkflowWorkItem,
		onRetryWorkflowWorkItem,
		workflowSelection,
		onSelectWorkflow,
	} = props;

	const composerRef = useMemo(() => setInputRef(tabId), [setInputRef, tabId]);

	const onSend = useCallback(
		async (payload: EditorSubmitPayload, options: UIModelOption) => {
			const configuration = allowContinuationInput
				? await sendContinuation(tabId, payload, options)
				: await sendMessage(tabId, payload, options);

			// Continuation input can be accepted for staging even when the
			// subsequent ContinueTurn command fails. Keep the Composer visible
			// for continuation flows so its retry and recovery controls remain
			// available in that case.
			if (configuration && !allowContinuationInput) {
				onSubmissionAccepted(tabId);
			}

			return configuration;
		},
		[allowContinuationInput, onSubmissionAccepted, sendContinuation, sendMessage, tabId]
	);
	const onCancelEditing = useCallback(() => {
		cancelEditing(tabId);
	}, [cancelEditing, tabId]);

	return (
		<div className={active && visible ? 'block' : 'hidden'}>
			<ComposerBox
				ref={composerRef}
				tabID={tabID}
				onSend={onSend}
				isActive={active}
				isVisible={visible}
				isBusy={isBusy}
				isGenerating={isGenerating}
				isHydrating={isHydrating}
				hasPendingAdmission={hasPendingAdmission}
				allowContinuationInput={allowContinuationInput}
				continuationCanContinue={continuationCanContinue}
				acceptedContinuation={acceptedContinuation}
				isAdmissionClosed={isAdmissionClosed}
				shortcutConfig={shortcutConfig}
				editingMessageId={editingMessageId}
				onContinueAcceptedContinuation={onContinueAcceptedContinuation}
				onCancelEditing={onCancelEditing}
				showPendingToolControls={showPendingToolControls}
				canContinueWithoutDraft={canContinueWithoutDraft}
				onExecutePendingTurnTools={onExecutePendingTurnTools}
				sessionToolCalls={sessionToolCalls}
				sessionToolOutputs={sessionToolOutputs}
				onRunSessionToolCall={onRunSessionToolCall}
				onRetrySessionToolCall={onRetrySessionToolCall}
				onSkipSessionToolCall={onSkipSessionToolCall}
				stagedAppContextUpdateCount={stagedAppContextUpdateCount}
				onDiscardStagedAppContext={onDiscardStagedAppContext}
				reviewItemCount={reviewItemCount}
				onOpenReview={onOpenReview}
				workflowManualItems={workflowManualItems}
				onExecuteWorkflowWorkItem={onExecuteWorkflowWorkItem}
				onRetryWorkflowWorkItem={onRetryWorkflowWorkItem}
				workflowSelection={workflowSelection}
				onSelectWorkflow={onSelectWorkflow}
				sessionID={sessionID}
			/>
		</div>
	);
}

export const TabInputPane = memo(TabInputPaneInner, (previous, next) => {
	if (previous.tabId !== next.tabId || previous.active !== next.active || previous.visible !== next.visible) {
		return false;
	}
	if (previous.tabID !== next.tabID || previous.sessionID !== next.sessionID) {
		return false;
	}

	// Hidden composers intentionally retain their draft state, but must not
	// receive every background Session streaming update. They get the latest
	// props as soon as they become active again.
	if (!next.active) {
		return true;
	}

	return (
		previous.isBusy === next.isBusy &&
		previous.isGenerating === next.isGenerating &&
		previous.isHydrating === next.isHydrating &&
		previous.hasPendingAdmission === next.hasPendingAdmission &&
		previous.allowContinuationInput === next.allowContinuationInput &&
		previous.continuationCanContinue === next.continuationCanContinue &&
		previous.isAdmissionClosed === next.isAdmissionClosed &&
		previous.editingMessageId === next.editingMessageId &&
		previous.runtimeStateUpdatedAt === next.runtimeStateUpdatedAt &&
		previous.shortcutConfig === next.shortcutConfig &&
		previous.onSubmissionAccepted === next.onSubmissionAccepted &&
		previous.showPendingToolControls === next.showPendingToolControls &&
		previous.canContinueWithoutDraft === next.canContinueWithoutDraft &&
		previous.sessionToolCalls === next.sessionToolCalls &&
		previous.sessionToolOutputs === next.sessionToolOutputs &&
		previous.stagedAppContextUpdateCount === next.stagedAppContextUpdateCount &&
		previous.reviewItemCount === next.reviewItemCount &&
		previous.workflowManualItems === next.workflowManualItems &&
		previous.workflowSelection?.generation === next.workflowSelection?.generation &&
		previous.onSelectWorkflow === next.onSelectWorkflow &&
		workflowSelectionKey(previous.workflowSelection) === workflowSelectionKey(next.workflowSelection)
	);
});
