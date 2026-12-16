import { memo, useCallback } from 'react';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';

import type { Continuation, SessionConfiguration } from '@/appsdk/sessions/base';
import type { SessionID, TurnID } from '@/appsdk/sessions/base_core';
import type { WorkflowSelection, WorkflowSessionPreparationFailure } from '@/appsdk/sessions/workflow';
import type { WorkflowDestinationOverride, WorkflowSelectionRequest } from '@/appsdk/sessions/workflow_base';
import type { UIModelOption } from '@/appsdk/uispec/ui_model';
import type { UIToolCall, UIToolOutput } from '@/appsdk/uispec/ui_tool';
import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { ComposerBox } from '@/chats/composer/composer_box';

function TabInputPaneInner(props: {
	tabId: string;
	tabID: string;
	sessionID?: SessionID;
	active: boolean;
	visible: boolean;
	isGenerating: boolean;
	isHydrating: boolean;
	conversationError?: string;
	conversationNotice?: string;
	preparationFailure?: WorkflowSessionPreparationFailure;
	onDismissConversationError?: () => void;
	allowContinuationInput: boolean;
	continuationCanContinue: boolean;
	continuationTargetTurnID?: TurnID;
	continuationTargetLabel?: string;
	acceptedContinuation?: Continuation;
	isAdmissionClosed: boolean;
	editingMessageId: string | null;
	onContinueAcceptedContinuation: () => void;
	setInputRef: (tabId: string, inst: ComposerBoxHandle | null) => void;
	shortcutConfig: ShortcutConfig;
	sendMessage: (
		tabId: string,
		payload: EditorSubmitPayload,
		options: UIModelOption
	) => Promise<SessionConfiguration | undefined>;
	sendContinuation: (
		tabId: string,
		payload: EditorSubmitPayload,
		options: UIModelOption,
		targetTurnID?: TurnID
	) => Promise<SessionConfiguration | undefined>;
	cancelEditing: (tabId: string) => void;
	onSubmissionStarted: (tabId: string) => void;
	onSubmissionFailed: (tabId: string) => void;
	canContinueWithoutDraft: boolean;
	approvalToolCallIDs: ReadonlySet<string>;
	approvalWorkflowWorkItemKeys: ReadonlySet<string>;
	onRequestToolApproval: (call: UIToolCall) => void;
	onRequestWorkflowApproval: (item: WorkflowManualWorkItem) => void;
	fastForwardActionCount: number;
	fastForwardApprovalCount: number;
	onFastForward: () => void;
	sessionToolCalls: UIToolCall[];
	sessionToolOutputs: UIToolOutput[];
	onRunSessionToolCall: (call: UIToolCall) => void;
	onRetrySessionToolCall: (call: UIToolCall) => void;
	onSkipSessionToolCall: (call: UIToolCall) => void;
	onCompleteSessionToolCallAsError: (call: UIToolCall) => void;
	stagedAppContextUpdateCount: number;
	onDiscardStagedAppContext: () => void;
	reviewItemCount: number;
	onOpenReview: () => void;
	workflowManualItems: WorkflowManualWorkItem[];
	onExecuteWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	onRetryWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	workflowSelection?: WorkflowSelection;
	onPersistWorkflowDestinationPreferences?: (
		selection: WorkflowSelectionRequest,
		overrides: WorkflowDestinationOverride[]
	) => Promise<boolean>;
}) {
	const {
		tabId,
		active,
		tabID,
		sessionID,
		visible,
		isGenerating,
		isHydrating,
		conversationError,
		conversationNotice,
		preparationFailure,
		onDismissConversationError,
		allowContinuationInput,
		continuationCanContinue,
		continuationTargetTurnID,
		continuationTargetLabel,
		acceptedContinuation,
		isAdmissionClosed,
		editingMessageId,
		onContinueAcceptedContinuation,
		setInputRef,
		shortcutConfig,
		sendMessage,
		sendContinuation,
		cancelEditing,
		onSubmissionStarted,
		onSubmissionFailed,
		canContinueWithoutDraft,
		approvalToolCallIDs,
		approvalWorkflowWorkItemKeys,
		onRequestToolApproval,
		onRequestWorkflowApproval,
		fastForwardActionCount,
		fastForwardApprovalCount,
		onFastForward,
		sessionToolCalls,
		sessionToolOutputs,
		onRunSessionToolCall,
		onRetrySessionToolCall,
		onSkipSessionToolCall,
		onCompleteSessionToolCallAsError,
		stagedAppContextUpdateCount,
		onDiscardStagedAppContext,
		reviewItemCount,
		onOpenReview,
		workflowManualItems,
		onExecuteWorkflowWorkItem,
		onRetryWorkflowWorkItem,
		workflowSelection,
		onPersistWorkflowDestinationPreferences,
	} = props;

	const composerRef = useCallback(
		(instance: ComposerBoxHandle | null) => {
			setInputRef(tabId, instance);
		},
		[setInputRef, tabId]
	);

	const onSend = useCallback(
		async (payload: EditorSubmitPayload, options: UIModelOption) => {
			return allowContinuationInput
				? await sendContinuation(tabId, payload, options, continuationTargetTurnID)
				: await sendMessage(tabId, payload, options);
		},
		[allowContinuationInput, continuationTargetTurnID, sendContinuation, sendMessage, tabId]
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
				isGenerating={isGenerating}
				isHydrating={isHydrating}
				conversationError={conversationError}
				conversationNotice={conversationNotice}
				preparationFailure={preparationFailure}
				onDismissConversationError={onDismissConversationError}
				allowContinuationInput={allowContinuationInput}
				continuationCanContinue={continuationCanContinue}
				acceptedContinuation={acceptedContinuation}
				continuationTargetLabel={continuationTargetLabel}
				isAdmissionClosed={isAdmissionClosed}
				shortcutConfig={shortcutConfig}
				onSubmissionStarted={() => {
					onSubmissionStarted(tabId);
				}}
				onSubmissionFailed={() => {
					onSubmissionFailed(tabId);
				}}
				editingMessageId={editingMessageId}
				onContinueAcceptedContinuation={onContinueAcceptedContinuation}
				onCancelEditing={onCancelEditing}
				canContinueWithoutDraft={canContinueWithoutDraft}
				approvalToolCallIDs={approvalToolCallIDs}
				approvalWorkflowWorkItemKeys={approvalWorkflowWorkItemKeys}
				onRequestToolApproval={onRequestToolApproval}
				onRequestWorkflowApproval={onRequestWorkflowApproval}
				fastForwardActionCount={fastForwardActionCount}
				fastForwardApprovalCount={fastForwardApprovalCount}
				onFastForward={onFastForward}
				sessionToolCalls={sessionToolCalls}
				sessionToolOutputs={sessionToolOutputs}
				onRunSessionToolCall={onRunSessionToolCall}
				onRetrySessionToolCall={onRetrySessionToolCall}
				onSkipSessionToolCall={onSkipSessionToolCall}
				onCompleteSessionToolCallAsError={onCompleteSessionToolCallAsError}
				stagedAppContextUpdateCount={stagedAppContextUpdateCount}
				onDiscardStagedAppContext={onDiscardStagedAppContext}
				reviewItemCount={reviewItemCount}
				onOpenReview={onOpenReview}
				workflowManualItems={workflowManualItems}
				onExecuteWorkflowWorkItem={onExecuteWorkflowWorkItem}
				onRetryWorkflowWorkItem={onRetryWorkflowWorkItem}
				workflowSelection={workflowSelection}
				sessionID={sessionID}
				onPersistWorkflowDestinationPreferences={onPersistWorkflowDestinationPreferences}
			/>
		</div>
	);
}

export const TabInputPane = memo(TabInputPaneInner);
