import type { RefObject } from 'react';
import { useMemo } from 'react';

import type { MenuStore } from '@ariakit/react';

import type { AttachmentHandle } from '@/appsdk/contexts/spec/attachment';
import { attachmentIdentityKey } from '@/appsdk/contexts/lib/attachment_identity';
import type { useComposerAttachments } from '@/appsdk/contexts/components/attachmentcomposer/hooks/use_attachment_draft';
import { ComposerAttachmentChipCollection } from '@/appsdk/contexts/components/attachmentcomposer/attachment_draft_chip_collection';
import { AttachmentPickerChip } from '@/appsdk/contexts/components/attachmentcomposer/attachment_picker_chip';
import { DirectoryChip } from '@/appsdk/contexts/components/attachmentcomposer/directory_attachment_chip';

type AttachmentController = ReturnType<typeof useComposerAttachments>;

interface ComposerAttachmentControlsProps {
	draft: AttachmentController;
	store: MenuStore;
	buttonRef: RefObject<HTMLButtonElement | null>;
	disabled?: boolean;
	shortcut?: string;
	onFocusInput?: () => void;
	handles?: AttachmentHandle[];
	removedHandles?: AttachmentHandle[];
	onRemoveHandle?: (handle: AttachmentHandle) => void;
	onRestoreHandles?: (handles: AttachmentHandle[]) => void;
	onClearHandles?: () => void;
}

const EMPTY_HANDLES: AttachmentHandle[] = [];

export function ComposerAttachmentControls({
	draft,
	store,
	buttonRef,
	disabled = false,
	shortcut,
	onFocusInput,
	handles = EMPTY_HANDLES,
	removedHandles = EMPTY_HANDLES,
	onRemoveHandle,
	onRestoreHandles,
	onClearHandles,
}: ComposerAttachmentControlsProps) {
	const standalone = useMemo(() => {
		const owned = new Set(draft.directoryGroups.flatMap(group => group.ownedAttachmentKeys));

		return draft.attachments.filter(item => !owned.has(attachmentIdentityKey(item)));
	}, [draft.attachments, draft.directoryGroups]);

	const activeCount = draft.attachments.length + handles.length;

	return (
		<>
			<AttachmentPickerChip
				store={store}
				buttonRef={buttonRef}
				shortcut={shortcut}
				onAttachFiles={draft.attachFiles}
				onAttachDirectory={draft.attachDirectory}
				onAttachURL={draft.attachURL}
				onUrlAttachmentModalClose={onFocusInput}
				attachments={draft.attachments}
				removedStandaloneAttachments={draft.removedStandaloneAttachments}
				directoryGroups={draft.directoryGroups}
				attachmentHandles={handles}
				removedAttachmentHandles={removedHandles}
				isInputLocked={disabled}
				addedPanelContent={
					<div className="space-y-1 text-xs">
						<p>{activeCount} attachments selected.</p>
						{activeCount > 0 ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs text-error rounded-lg"
								disabled={disabled}
								onClick={() => {
									draft.clearAttachments();
									onClearHandles?.();
									store.hide();
								}}
							>
								Clear all attachments
							</button>
						) : null}
					</div>
				}
			/>

			<ComposerAttachmentChipCollection
				attachments={standalone}
				removedAttachments={draft.removedStandaloneAttachments}
				attachmentHandles={handles}
				removedAttachmentHandles={removedHandles}
				onRemoveAttachment={draft.removeAttachment}
				onRemoveAttachmentHandle={handle => onRemoveHandle?.(handle)}
				onRestoreAttachments={draft.restoreStandaloneAttachments}
				onRestoreAttachmentHandles={items => onRestoreHandles?.(items)}
				onClearAttachmentChoices={() => {
					draft.clearStandaloneAttachments();
					onClearHandles?.();
				}}
				onChangeAttachmentContentBlockMode={draft.changeAttachmentMode}
				disabled={disabled}
			/>

			{draft.directoryGroups.map(group => (
				<DirectoryChip
					key={group.id}
					group={group}
					attachments={draft.attachments}
					onChangeAttachmentContentBlockMode={draft.changeAttachmentMode}
					onRemoveDirectoryGroup={draft.removeDirectoryGroup}
					onRemoveDirectoryAttachments={draft.removeDirectoryAttachments}
					onRestoreDirectoryAttachments={draft.restoreDirectoryAttachments}
					onRemoveOverflowDir={draft.removeOverflowDir}
					disabled={disabled}
				/>
			))}
		</>
	);
}
