import type { ReactNode, RefObject } from 'react';
import { useEffect, useState } from 'react';
import { LuFolder, LuLink, LuPaperclip, LuUpload } from 'react-icons/lu';

import type { MenuStore } from '@ariakit/react';
import { MenuButton, MenuItem, useStoreState } from '@ariakit/react';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
	actionTriggerMenuMetaClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { AttachmentDraftItem, AttachmentHandle } from '@/appsdk/contexts/spec/attachment';
import type { DirectoryAttachmentGroup } from '@/appsdk/contexts/spec/attachment_draft';
import { attachmentHandleKey, attachmentIdentityKey } from '@/appsdk/contexts/lib/attachment_identity';
import { UrlAttachmentModal } from '@/appsdk/contexts/components/attachmentcomposer/attachment_url_modal';

export interface AttachmentPickerChipProps {
	store: MenuStore;
	buttonRef: RefObject<HTMLButtonElement | null>;
	shortcut?: string;

	onAttachFiles: () => Promise<void> | void;
	onAttachDirectory: () => Promise<void> | void;
	onAttachURL: (url: string) => Promise<void> | void;

	onOpenUrlAttachmentModal?: () => void;
	onUrlAttachmentModalClose?: () => void;

	attachments: AttachmentDraftItem[];
	removedStandaloneAttachments: AttachmentDraftItem[];
	directoryGroups: DirectoryAttachmentGroup[];
	attachmentHandles?: AttachmentHandle[];
	removedAttachmentHandles?: AttachmentHandle[];

	/**
	 * Application-owned content shown in the selected-attachment panel.
	 *
	 * The contexts domain does not know workflow routing, document imports,
	 * or any application-specific attachment destination.
	 */
	addedPanelContent?: ReactNode;
	addedPanelHelp?: ReactNode;

	isInputLocked?: boolean;
}

function AttachmentPickerChipInner({
	store,
	buttonRef,
	shortcut,
	onAttachFiles,
	onAttachDirectory,
	onAttachURL,
	onOpenUrlAttachmentModal,
	onUrlAttachmentModalClose,
	attachments,
	removedStandaloneAttachments,
	directoryGroups,
	attachmentHandles = [],
	removedAttachmentHandles = [],
	addedPanelContent,
	addedPanelHelp,
	isInputLocked = false,
}: AttachmentPickerChipProps) {
	const [isUrlModalOpen, setIsUrlModalOpen] = useState(false);
	const open = useStoreState(store, 'open');

	const tooltip = shortcut ? `Attach files, folders, or URLs (${shortcut})` : 'Attach files, folders, or URLs';

	const attachmentCount = attachments.length + attachmentHandles.length;
	const directoryCount = directoryGroups.length;

	const activeAttachmentKeys = new Set([
		...attachments.map(attachment => attachmentIdentityKey(attachment)),
		...attachmentHandles.map(handle => attachmentHandleKey(handle)),
	]);

	const notAddedAttachmentKeys = new Set<string>();

	for (const attachment of removedStandaloneAttachments) {
		const key = attachmentIdentityKey(attachment);
		if (!activeAttachmentKeys.has(key)) {
			notAddedAttachmentKeys.add(key);
		}
	}

	for (const group of directoryGroups) {
		for (const attachment of group.removedAttachments) {
			const key = attachmentIdentityKey(attachment);
			if (!activeAttachmentKeys.has(key)) {
				notAddedAttachmentKeys.add(key);
			}
		}
	}

	for (const handle of removedAttachmentHandles) {
		const key = attachmentHandleKey(handle);
		if (!activeAttachmentKeys.has(key)) {
			notAddedAttachmentKeys.add(key);
		}
	}

	const notAddedAttachmentCount = notAddedAttachmentKeys.size;
	const hasAttachmentChoices = attachmentCount > 0 || notAddedAttachmentCount > 0 || directoryCount > 0;

	const attachmentStatusSummary =
		attachmentCount > 0 || notAddedAttachmentCount > 0
			? `${attachmentCount} added${notAddedAttachmentCount > 0 ? ` · ${notAddedAttachmentCount} not added` : ''}`
			: null;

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
		onOpenUrlAttachmentModal?.();
		closeMenu();
		setIsUrlModalOpen(true);
	};

	return (
		<div className="relative shrink-0" data-attachment-picker>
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
					emptyLabel="Choose Files, Folder, or Link / URL above to add it to this request."
					help={
						addedPanelHelp ??
						'Added files and folders remain part of this local draft until they are removed, cleared, or submitted.'
					}
				>
					{addedPanelContent}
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

export function AttachmentPickerChip(props: AttachmentPickerChipProps) {
	const { isInputLocked = false, store } = props;

	useEffect(() => {
		if (isInputLocked) {
			store.hide();
		}
	}, [isInputLocked, store]);

	return <AttachmentPickerChipInner key={isInputLocked ? 'locked' : 'unlocked'} {...props} />;
}
