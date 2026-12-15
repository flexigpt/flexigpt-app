import { useEffect, useRef, useState } from 'react';
import { FiInfo } from 'react-icons/fi';

import { MenuButton, MenuItem, useMenuStore } from '@ariakit/react';

import {
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuItemClasses,
} from '@/components/action_trigger_chip';
import { HoverTip } from '@/components/hover_tip';
import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowExecutionPresentation } from '@/appsdk/sessions/workflow';
import { conversationActionButtonClasses } from '@/chats/conversation/workflow_runtime_controls';
import { sanitizeConversationTitle } from '@/chats/tabs/tabs_model';
import { humanizeWorkflowState } from '@/chats/workflowsession/conversation_labels';

interface ConversationDetailsMenuProps {
	executions: WorkflowExecutionPresentation[];
	onInspectExecution: (executionID: string) => void;
	conversationTitle: string;
	onRenameConversation?: (title: string) => void;
}

export function ConversationDetailsMenu({
	executions,
	onInspectExecution,
	conversationTitle,
	onRenameConversation,
}: ConversationDetailsMenuProps) {
	const menu = useMenuStore({ placement: 'bottom-end', focusLoop: true });
	const [renameOpen, setRenameOpen] = useState(false);
	const [draftTitle, setDraftTitle] = useState('');
	const renameInputRef = useRef<HTMLInputElement | null>(null);
	const hasActions = executions.length > 0 || onRenameConversation !== undefined;

	useEffect(() => {
		if (!renameOpen) {
			return;
		}
		const frame = window.requestAnimationFrame(() => {
			renameInputRef.current?.focus({ preventScroll: true });
			renameInputRef.current?.select();
		});
		return () => {
			window.cancelAnimationFrame(frame);
		};
	}, [renameOpen]);

	return (
		<>
			<HoverTip content="Conversation details and actions" placement="left">
				<MenuButton
					store={menu}
					className={conversationActionButtonClasses}
					disabled={!hasActions}
					aria-label="Conversation details and actions"
				>
					<FiInfo size={20} />
				</MenuButton>
			</HoverTip>
			<ActionTriggerMenu store={menu}>
				<ActionTriggerMenuHeader>
					<div className="text-xs font-semibold">Conversation details</div>
				</ActionTriggerMenuHeader>
				<ActionTriggerMenuBody className="space-y-1">
					{[...executions].toReversed().map(execution => (
						<MenuItem
							key={execution.executionID}
							store={menu}
							className={`${actionTriggerMenuItemClasses} items-start`}
							onClick={() => {
								menu.hide();
								onInspectExecution(execution.executionID);
							}}
						>
							<div className="min-w-0 flex-1">
								<div className="truncate text-xs font-medium">{execution.workflow?.workflowName || 'Workflow run'}</div>
								<div className="text-base-content/60 mt-1 text-xs">
									{humanizeWorkflowState(execution.outcome?.kind ?? execution.state)}
									{' · '}
									{new Date(execution.createdAt).toLocaleString()}
								</div>
							</div>
						</MenuItem>
					))}
					{onRenameConversation ? (
						<MenuItem
							store={menu}
							className={actionTriggerMenuItemClasses}
							onClick={() => {
								menu.hide();
								setDraftTitle(conversationTitle);
								setRenameOpen(true);
							}}
						>
							Rename conversation
						</MenuItem>
					) : null}
				</ActionTriggerMenuBody>
			</ActionTriggerMenu>

			{renameOpen ? (
				<ModalDialog
					isOpen
					onClose={() => {
						setRenameOpen(false);
					}}
				>
					<div className="modal-box bg-base-200 max-w-lg rounded-2xl p-0">
						<ModalHeader
							title="Rename conversation"
							onClose={() => {
								setRenameOpen(false);
							}}
						/>
						<form
							onSubmit={event => {
								event.preventDefault();
								const title = sanitizeConversationTitle(draftTitle);
								if (!title || !onRenameConversation) {
									return;
								}
								onRenameConversation(title);
								setRenameOpen(false);
							}}
						>
							<div className="p-4">
								<label htmlFor="conversation-rename-title" className="mb-2 block text-sm">
									Conversation title
								</label>
								<input
									id="conversation-rename-title"
									ref={renameInputRef}
									data-disable-chat-shortcuts="true"
									className="input w-full rounded-xl"
									value={draftTitle}
									onChange={event => {
										setDraftTitle(event.currentTarget.value);
									}}
								/>
							</div>
							<ModalActions>
								<button
									type="submit"
									className="btn btn-primary rounded-xl"
									disabled={!sanitizeConversationTitle(draftTitle)}
								>
									Save
								</button>
							</ModalActions>
						</form>
					</div>
					<ModalBackdrop enabled />
				</ModalDialog>
			) : null}
		</>
	);
}
