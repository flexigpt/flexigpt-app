import type { ComponentProps } from 'react';
import { memo, useCallback } from 'react';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import type { SessionConfiguration } from '@/appsdk/sessions/spec/base';
import type { WorkflowResponseTarget } from '@/appsdk/sessions/spec/workflow';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import { ComposerBox } from '@/chats/composer/composer_box';

type ComposerProps = ComponentProps<typeof ComposerBox>;
type Submission = (
	tabId: string,
	payload: EditorSubmitPayload,
	options: UIModelOption
) => Promise<SessionConfiguration | undefined>;

interface TabInputPaneProps extends Omit<
	ComposerProps,
	'ref' | 'onSend' | 'isActive' | 'isVisible' | 'onCancelEditing' | 'onSubmissionStarted' | 'onSubmissionFailed'
> {
	tabId: string;
	active: boolean;
	visible: boolean;
	inputMode?: 'message' | 'continuation';
	continuationTarget?: WorkflowResponseTarget;
	continuationInputKey?: string;
	setInputRef: (tabId: string, input: ComposerBoxHandle | null) => void;
	sendMessage: Submission;
	sendContinuation: (
		tabId: string,
		payload: EditorSubmitPayload,
		options: UIModelOption,
		target?: WorkflowResponseTarget,
		inputKey?: string
	) => Promise<SessionConfiguration | undefined>;
	cancelEditing: (tabId: string) => void;
	onSubmissionStarted: (tabId: string) => void;
	onSubmissionFailed: (tabId: string) => void;
}

export const TabInputPane = memo(function TabInputPane({
	tabId,
	active,
	visible,
	inputMode = 'message',
	continuationTarget,
	continuationInputKey,
	setInputRef,
	sendMessage,
	sendContinuation,
	cancelEditing,
	onSubmissionStarted,
	onSubmissionFailed,
	...composer
}: TabInputPaneProps) {
	const composerRef = useCallback(
		(input: ComposerBoxHandle | null) => {
			setInputRef(tabId, input);
		},
		[setInputRef, tabId]
	);
	const continuation = inputMode === 'continuation';
	const onSend = useCallback(
		(payload: EditorSubmitPayload, options: UIModelOption) =>
			continuation
				? sendContinuation(tabId, payload, options, continuationTarget, continuationInputKey)
				: sendMessage(tabId, payload, options),
		[continuation, continuationTarget, continuationInputKey, sendContinuation, sendMessage, tabId]
	);

	return (
		<div className={active && visible ? 'block' : 'hidden'}>
			<ComposerBox
				{...composer}
				ref={composerRef}
				inputMode={inputMode}
				isActive={active}
				isVisible={visible}
				onSend={onSend}
				onCancelEditing={() => {
					cancelEditing(tabId);
				}}
				onSubmissionStarted={() => {
					onSubmissionStarted(tabId);
				}}
				onSubmissionFailed={() => {
					onSubmissionFailed(tabId);
				}}
			/>
		</div>
	);
});
