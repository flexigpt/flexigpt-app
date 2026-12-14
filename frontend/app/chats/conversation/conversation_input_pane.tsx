import { memo, useCallback } from 'react';

import type { Continuation, SessionConfiguration } from '@/spec/session/base';
import type { SessionID, TurnID } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { UIToolCall, UIToolOutput } from '@/spec/session/ui_tool';
import type { WorkflowSelection, WorkflowSessionPreparationFailure } from '@/spec/session/workflow';
import type { WorkflowDestinationOverride, WorkflowSelectionRequest } from '@/spec/session/workflow_base';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import { ComposerBox } from '@/chats/composer/composer_box';

function TabInputPaneInner(props: {
	tabId: string;
	tabID: string;
	sessionID?: SessionID;
	active: boolean;
	visible: boolean;
	isGenerating: boolean;
	isHydrating: boolean;
	hasPendingAdmission: boolean;
	conversationError?: string;
	conversationNotice?: string;
	preparationFailure?: WorkflowSessionPreparationFailure;
	onDismissConversationError?: () => void;
	onRetryPendingSubmission?: () => Promise<void>;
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
	showPendingToolControls: boolean;
	canContinueWithoutDraft: boolean;
	onExecutePendingTurnTools: (continueTurn: boolean) => void;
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
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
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
		hasPendingAdmission,
		conversationError,
		conversationNotice,
		preparationFailure,
		onDismissConversationError,
		onRetryPendingSubmission,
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
		showPendingToolControls,
		canContinueWithoutDraft,
		onExecutePendingTurnTools,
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
		onSelectWorkflow,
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
				hasPendingAdmission={hasPendingAdmission}
				conversationError={conversationError}
				conversationNotice={conversationNotice}
				preparationFailure={preparationFailure}
				onDismissConversationError={onDismissConversationError}
				onRetryPendingSubmission={onRetryPendingSubmission}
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
				showPendingToolControls={showPendingToolControls}
				canContinueWithoutDraft={canContinueWithoutDraft}
				onExecutePendingTurnTools={onExecutePendingTurnTools}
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
				onSelectWorkflow={onSelectWorkflow}
				sessionID={sessionID}
				onPersistWorkflowDestinationPreferences={onPersistWorkflowDestinationPreferences}
			/>
		</div>
	);
}

export const TabInputPane = memo(TabInputPaneInner);
