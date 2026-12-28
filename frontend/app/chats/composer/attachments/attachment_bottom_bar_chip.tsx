import type { RefObject } from 'react';
import { useEffect, useState } from 'react';
import { LuFolder, LuLink, LuPaperclip, LuUpload } from 'react-icons/lu';

import type { MenuStore } from '@ariakit/react';
import { MenuButton, MenuItem, useStoreState } from '@ariakit/react';

import type { AttachmentHandle } from '@/appsdk/contexts/spec/attachment';
import type { UIAttachment } from '@/appsdk/sessions/spec/ui_conversation';
import type { WorkflowEntryAttachmentDestination } from '@/appsdk/sessions/spec/workflow_base';
import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
	actionTriggerMenuMetaClasses,
} from '@/appsdk/app/components/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/appsdk/app/components/composer_dropdown_selected_panel';
import { HoverTip } from '@/appsdk/app/components/hover_tip';
import { WorkflowAttachmentDestinationKind } from '@/appsdk/sessions/spec/workflow_base';

import type { DirectoryAttachmentGroup } from '@/chats/composer/attachments/attachment_editor_utils';
import { UrlAttachmentModal } from '@/chats/composer/attachments/attachment_url_modal';
import {
	defaultWorkflowAttachmentDestination,
	workflowAttachmentHandleKey,
	workflowAttachmentSourceKey,
} from '@/chats/composer/workflows/workflow_attachment_routing';

interface AttachmentBottomBarChipProps {
	store: MenuStore;
	buttonRef: RefObject<HTMLButtonElement | null>;
	shortcut?: string;
	onAttachFiles: () => Promise<void> | void;
	onAttachDirectory: () => Promise<void> | void;
	onAttachURL: (url: string) => Promise<void> | void;
	onOpenAttachmentUrlModal?: () => void;
	onUrlAttachmentModalClose?: () => void;
	attachments: UIAttachment[];
	removedStandaloneAttachments: UIAttachment[];
	directoryGroups: DirectoryAttachmentGroup[];
	attachmentHandles?: AttachmentHandle[];
	removedAttachmentHandles?: AttachmentHandle[];
	workflowAttachmentDestinations?: WorkflowEntryAttachmentDestination[];
	workflowAttachmentDestinationByKey?: Readonly<Record<string, string>>;
	onWorkflowAttachmentDestinationChange?: (attachmentKey: string, destination: string) => void;
	isInputLocked?: boolean;
}

function workflowAttachmentDestinationLabel(destination: WorkflowEntryAttachmentDestination): string {
	if (destination.displayName.trim()) {
		return destination.displayName;
	}

	return destination.kind === WorkflowAttachmentDestinationKind.SharedMessage ? 'Shared message' : 'Workflow input';
}

function WorkflowAttachmentDestinationControls({
	attachments,
	attachmentHandles,
	destinations,
	destinationByAttachmentKey,
	disabled,
	onChange,
}: {
	attachments: UIAttachment[];
	attachmentHandles: AttachmentHandle[];
	destinations: WorkflowEntryAttachmentDestination[];
	destinationByAttachmentKey: Readonly<Record<string, string>>;
	disabled: boolean;
	onChange?: (attachmentKey: string, destination: string) => void;
}) {
	const supportsWorkflowData = destinations.some(
		destination => destination.kind === WorkflowAttachmentDestinationKind.WorkflowData
	);

	if (!onChange) {
		return null;
	}

	const defaultDestination = defaultWorkflowAttachmentDestination(destinations);
	const routedItems = [
		...attachments.map(attachment => ({
			key: workflowAttachmentSourceKey(attachment),
			label: attachment.label?.trim() || 'Attachment',
		})),
		...attachmentHandles.map(handle => ({
			key: workflowAttachmentHandleKey(handle),
			label: handle.label?.trim() || 'Captured attachment',
		})),
	];

	const unavailableRouteCount = routedItems.filter(item => {
		const selected = destinationByAttachmentKey[item.key];

		return selected !== undefined && !destinations.some(destination => destination.key === selected);
	}).length;

	if (!supportsWorkflowData && unavailableRouteCount === 0) {
		return null;
	}

	if (routedItems.length === 0) {
		return null;
	}

	return (
		<section className="border-base-content/10 bg-base-100 mt-2 space-y-2 rounded-xl border p-2">
			<div>
				<div className="text-xs font-medium">Attachment destinations</div>
				{unavailableRouteCount > 0 ? (
					<p className="text-warning mt-1 text-[11px]">
						{unavailableRouteCount} attachment destination{unavailableRouteCount === 1 ? '' : 's'} no longer belongs to
						the selected Workflow. Choose a listed destination before submission.
					</p>
				) : (
					<p className="text-base-content/60 mt-1 text-[11px]">
						Shared message input is the normal destination. Workflow data destinations are captured with the next
						execution.
					</p>
				)}
			</div>

			{routedItems.map(item => {
				const selected = destinationByAttachmentKey[item.key] ?? defaultDestination ?? '';
				const knownSelection = destinations.some(destination => destination.key === selected);

				return (
					<label key={item.key} className="flex min-w-0 items-center gap-2">
						<span className="min-w-0 flex-1 truncate text-xs">{item.label}</span>
						<select
							data-disable-chat-shortcuts="true"
							className="select select-xs max-w-48 rounded-lg"
							value={selected}
							disabled={disabled}
							onChange={event => {
								onChange(item.key, event.currentTarget.value);
							}}
						>
							{selected && !knownSelection ? <option value={selected}>Unavailable destination</option> : null}
							{destinations.map(destination => (
								<option key={destination.key} value={destination.key}>
									{workflowAttachmentDestinationLabel(destination)}
								</option>
							))}
						</select>
					</label>
				);
			})}
		</section>
	);
}

function AttachmentBottomBarChipInner({
	store,
	buttonRef,
	shortcut,
	onAttachFiles,
	onAttachDirectory,
	onAttachURL,
	onOpenAttachmentUrlModal,
	onUrlAttachmentModalClose,
	attachments,
	removedStandaloneAttachments,
	directoryGroups,
	attachmentHandles = [],
	removedAttachmentHandles = [],
	workflowAttachmentDestinations = [],
	workflowAttachmentDestinationByKey = {},
	onWorkflowAttachmentDestinationChange,
	isInputLocked = false,
}: AttachmentBottomBarChipProps) {
	const [isUrlModalOpen, setIsUrlModalOpen] = useState(false);
	const open = useStoreState(store, 'open');
	const tooltip = shortcut ? `Attach files, folders, or URLs (${shortcut})` : 'Attach files, folders, or URLs';

	const attachmentCount = attachments.length + attachmentHandles.length;
	const directoryCount = directoryGroups.length;
	const activeAttachmentKeys = new Set([
		...attachments.map(attachment => workflowAttachmentSourceKey(attachment)),
		...attachmentHandles.map(handle => workflowAttachmentHandleKey(handle)),
	]);
	const notAddedAttachmentKeys = new Set<string>();

	for (const attachment of removedStandaloneAttachments) {
		const key = workflowAttachmentSourceKey(attachment);
		if (!activeAttachmentKeys.has(key)) {
			notAddedAttachmentKeys.add(key);
		}
	}
	for (const group of directoryGroups) {
		for (const attachment of group.removedAttachments ?? []) {
			const key = workflowAttachmentSourceKey(attachment);
			if (!activeAttachmentKeys.has(key)) {
				notAddedAttachmentKeys.add(key);
			}
		}
	}
	for (const handle of removedAttachmentHandles) {
		const key = workflowAttachmentHandleKey(handle);
		if (!activeAttachmentKeys.has(key)) {
			notAddedAttachmentKeys.add(key);
		}
	}

	const notAddedAttachmentCount = notAddedAttachmentKeys.size;
	const attachmentStatusSummary =
		attachmentCount > 0 || notAddedAttachmentCount > 0
			? `${attachmentCount} added${notAddedAttachmentCount > 0 ? ` · ${notAddedAttachmentCount} not added` : ''}`
			: null;
	const hasAttachmentChoices = attachmentStatusSummary !== null || directoryCount > 0;
	const addedAttachmentSummary = [
		attachmentStatusSummary,
		directoryCount > 0 ? `${directoryCount} folder${directoryCount === 1 ? '' : 's'}` : null,
	]
		.filter((value): value is string => value !== null)
		.join(' · ');
	const chipTone = open
		? 'border-base-300 bg-base-300/60'
		: hasAttachmentChoices
			? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15'
			: '';

	const closeMenu = () => {
		store.hide();
	};

	const handlePickFiles = async () => {
		await onAttachFiles();
		closeMenu();
	};

	const handlePickDirectory = async () => {
		await onAttachDirectory();
		closeMenu();
	};

	const handlePickURL = () => {
		onOpenAttachmentUrlModal?.();
		closeMenu();
		setIsUrlModalOpen(true);
	};

	return (
		<div className="relative shrink-0" data-bottom-bar-attachments>
			<HoverTip content={tooltip} placement="top">
				<MenuButton
					ref={buttonRef}
					store={store}
					disabled={isInputLocked}
					className={`${actionTriggerChipButtonClasses} ${chipTone} hover:text-base-content ${
						isInputLocked ? 'opacity-60' : ''
					}`}
					aria-label={tooltip}
				>
					<ActionTriggerChipContent icon={<LuPaperclip size={16} />} label="Attachments" open={open} />
				</MenuButton>
			</HoverTip>

			<ActionTriggerMenu store={store} data-menu-kind="attachments">
				<ActionTriggerMenuHeader>
					<div className={actionTriggerMenuHeaderRowClasses}>
						<div className="min-w-0 flex-1 truncate text-xs font-semibold">Attachments</div>
						<span className={actionTriggerMenuMetaClasses}>{addedAttachmentSummary || '0 added'}</span>
					</div>
				</ActionTriggerMenuHeader>

				<ActionTriggerMenuBody>
					<MenuItem
						onClick={() => {
							void handlePickFiles();
						}}
						className={actionTriggerMenuItemClasses}
					>
						<LuUpload size={14} />
						<span>Multiple Files...</span>
					</MenuItem>
					<MenuItem
						onClick={() => {
							void handlePickDirectory();
						}}
						className={actionTriggerMenuItemClasses}
					>
						<LuFolder size={14} />
						<span>Folder...</span>
					</MenuItem>
					<MenuItem onClick={handlePickURL} className={actionTriggerMenuItemClasses}>
						<LuLink size={14} />
						<span>Link or URL...</span>
					</MenuItem>
				</ActionTriggerMenuBody>

				<ComposerDropdownSelectedPanel
					label="Added attachments"
					ariaLabel="Added attachments"
					isEmpty={!hasAttachmentChoices}
					emptyLabel="Choose Files, Folder, or Link / URL above to add it to this message."
					help="Added files and folders appear in the composer attachment bar. Not-added candidates remain available there until restored, cleared, or sent."
				>
					<WorkflowAttachmentDestinationControls
						attachments={attachments}
						attachmentHandles={attachmentHandles}
						destinations={workflowAttachmentDestinations}
						destinationByAttachmentKey={workflowAttachmentDestinationByKey}
						disabled={isInputLocked}
						onChange={onWorkflowAttachmentDestinationChange}
					/>
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>

			<UrlAttachmentModal
				isOpen={isUrlModalOpen && !isInputLocked}
				onClose={() => {
					setIsUrlModalOpen(false);
					onUrlAttachmentModalClose?.();
				}}
				onAttachURL={onAttachURL}
			/>
		</div>
	);
}

export function AttachmentBottomBarChip(props: AttachmentBottomBarChipProps) {
	const { isInputLocked = false, store } = props;

	useEffect(() => {
		if (isInputLocked) {
			store.hide();
		}
	}, [isInputLocked, store]);

	// A lock transition remounts the stateful picker, which resets the URL
	// modal without scheduling a state update from an effect.
	return (
		<AttachmentBottomBarChipInner
			key={isInputLocked ? 'locked' : 'unlocked'}
			store={store}
			buttonRef={props.buttonRef}
			shortcut={props.shortcut}
			onAttachFiles={props.onAttachFiles}
			onAttachDirectory={props.onAttachDirectory}
			onAttachURL={props.onAttachURL}
			onOpenAttachmentUrlModal={props.onOpenAttachmentUrlModal}
			onUrlAttachmentModalClose={props.onUrlAttachmentModalClose}
			attachments={props.attachments}
			removedStandaloneAttachments={props.removedStandaloneAttachments}
			directoryGroups={props.directoryGroups}
			attachmentHandles={props.attachmentHandles}
			removedAttachmentHandles={props.removedAttachmentHandles}
			workflowAttachmentDestinations={props.workflowAttachmentDestinations}
			workflowAttachmentDestinationByKey={props.workflowAttachmentDestinationByKey}
			onWorkflowAttachmentDestinationChange={props.onWorkflowAttachmentDestinationChange}
			isInputLocked={isInputLocked}
		/>
	);
}
