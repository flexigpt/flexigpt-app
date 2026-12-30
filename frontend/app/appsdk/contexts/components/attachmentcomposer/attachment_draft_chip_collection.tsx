import { useMemo, useState } from 'react';
import { LuChevronDown, LuChevronUp, LuFileText, LuImage, LuLink, LuPaperclip, LuPlus, LuX } from 'react-icons/lu';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	actionTriggerChipRemoveButtonClasses,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuMetaClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { SearchableMenuInput } from '@/appsdk/app/components/searchmenu/searchable_menu';
import { useSearchableMenuState } from '@/appsdk/app/components/searchmenu/searchable_menu_utils';

import type {
	AttachmentContentBlockMode,
	AttachmentDraftItem,
	AttachmentHandle,
} from '@/appsdk/contexts/spec/attachment';
import { ATTACHMENT_MODE_LABELS, AttachmentKind } from '@/appsdk/contexts/spec/attachment';
import {
	attachmentDisplayLabel,
	attachmentHandleKey,
	attachmentIdentityKey,
	attachmentSourcePath,
} from '@/appsdk/contexts/lib/attachment_identity';
import { AttachmentChip } from '@/appsdk/contexts/components/attachmentcomposer/attachment_chip';

interface SourceAttachmentItem {
	source: 'attachment';
	key: string;
	attachment: AttachmentDraftItem;
}

interface CapturedAttachmentItem {
	source: 'handle';
	key: string;
	handle: AttachmentHandle;
}

type ComposerAttachmentItem = SourceAttachmentItem | CapturedAttachmentItem;

interface ComposerAttachmentChipCollectionProps {
	attachments: AttachmentDraftItem[];
	removedAttachments: AttachmentDraftItem[];
	attachmentHandles: AttachmentHandle[];
	removedAttachmentHandles: AttachmentHandle[];
	onRemoveAttachment: (attachment: AttachmentDraftItem) => void;
	onRemoveAttachmentHandle: (handle: AttachmentHandle) => void;
	onRestoreAttachments: (attachments: AttachmentDraftItem[]) => void;
	onRestoreAttachmentHandles: (handles: AttachmentHandle[]) => void;
	onClearAttachmentChoices: () => void;
	onChangeAttachmentContentBlockMode: (attachment: AttachmentDraftItem, mode: AttachmentContentBlockMode) => void;
	disabled?: boolean;
}

function sourceAttachmentItem(attachment: AttachmentDraftItem): SourceAttachmentItem {
	return {
		source: 'attachment',
		key: `attachment:${attachmentIdentityKey(attachment)}`,
		attachment,
	};
}

function capturedAttachmentItem(handle: AttachmentHandle): CapturedAttachmentItem {
	return {
		source: 'handle',
		key: `handle:${attachmentHandleKey(handle)}`,
		handle,
	};
}

function attachmentItemLabel(item: ComposerAttachmentItem): string {
	return item.source === 'attachment'
		? attachmentDisplayLabel(item.attachment)
		: item.handle.label?.trim() || 'Captured attachment';
}

function attachmentItemSearchText(item: ComposerAttachmentItem): string {
	if (item.source === 'attachment') {
		return [attachmentItemLabel(item), attachmentSourcePath(item.attachment)].join('\n');
	}

	return [attachmentItemLabel(item), item.handle.kind].join('\n');
}

function attachmentItemTitle(item: ComposerAttachmentItem): string {
	const label = attachmentItemLabel(item);

	if (item.source === 'handle') {
		return label;
	}

	const path = attachmentSourcePath(item.attachment);
	return path && path !== label ? `${label}\n${path}` : label;
}

function attachmentSearchScore(item: ComposerAttachmentItem, normalizedQuery: string): number {
	if (!normalizedQuery) {
		return 0;
	}

	const searchText = attachmentItemSearchText(item).toLocaleLowerCase();
	if (!searchText.includes(normalizedQuery)) {
		return -1;
	}

	const label = attachmentItemLabel(item).toLocaleLowerCase();
	let score = 0;
	if (label === normalizedQuery) {
		score += 1000;
	} else if (label.startsWith(normalizedQuery)) {
		score += 600;
	} else if (label.includes(normalizedQuery)) {
		score += 350;
	}

	const index = searchText.indexOf(normalizedQuery);
	if (index >= 0) {
		score += Math.max(0, 120 - index);
	}

	return score;
}

function CapturedAttachmentHandleChip({
	handle,
	onRemove,
	fullWidth = false,
	disabled = false,
}: {
	handle: AttachmentHandle;
	onRemove: (handle: AttachmentHandle) => void;
	fullWidth?: boolean;
	disabled?: boolean;
}) {
	const displayLabel = handle.label?.trim() || 'Captured attachment';
	const isLabelTruncated = displayLabel.length > 40;
	const label = isLabelTruncated ? `${displayLabel.slice(0, 37)}...` : displayLabel;
	const modeLabel = ATTACHMENT_MODE_LABELS[handle.mode] ?? handle.mode;
	const source = handle.origPath?.trim() || handle.path?.trim() || handle.url?.trim();
	const title = [displayLabel, source && source !== displayLabel ? source : undefined]
		.filter((value): value is string => Boolean(value))
		.join('\n');

	const icon =
		handle.kind === AttachmentKind.image ? (
			<LuImage size={14} />
		) : handle.kind === AttachmentKind.url ? (
			<LuLink size={14} />
		) : (
			<LuFileText size={14} />
		);

	return (
		<div
			className={`bg-base-200 hover:bg-base-300/80 text-base-content flex items-center gap-2 rounded-2xl px-2 py-0 ${
				fullWidth ? 'w-full' : 'shrink-0'
			}`}
			title={title}
			data-attachment-chip="captured-attachment"
		>
			<span className="shrink-0">{icon}</span>
			<span className={`${fullWidth ? 'min-w-0 flex-1' : 'max-w-64'} truncate`}>{label}</span>

			<div className="ml-auto flex shrink-0 items-center gap-1">
				<span className="badge badge-ghost badge-xs" title="Captured attachment mode">
					{modeLabel}
				</span>
				<button
					type="button"
					className="btn btn-ghost btn-xs text-error shrink-0 px-1 py-0 shadow-none"
					disabled={disabled}
					onClick={() => {
						onRemove(handle);
					}}
					title="Remove attachment"
					aria-label={`Remove ${displayLabel}`}
				>
					<LuX size={14} />
				</button>
			</div>
		</div>
	);
}

/**
 * There is one non-directory attachment surface in the composer. It contains
 * both new source attachments and immutable handles restored from a message.
 * DirectoryAttachmentGroup values remain separate DirectoryChip instances.
 */
export function ComposerAttachmentChipCollection({
	attachments,
	removedAttachments,
	attachmentHandles,
	removedAttachmentHandles,
	onRemoveAttachment,
	onRemoveAttachmentHandle,
	onRestoreAttachments,
	onRestoreAttachmentHandles,
	onClearAttachmentChoices,
	onChangeAttachmentContentBlockMode,
	disabled = false,
}: ComposerAttachmentChipCollectionProps) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const open = useStoreState(menu, 'open');
	const [query, setQuery] = useSearchableMenuState(open);
	const [removedOpen, setRemovedOpen] = useState(false);

	const addedItems = useMemo<ComposerAttachmentItem[]>(
		() => [
			...attachments.map(s => {
				return sourceAttachmentItem(s);
			}),
			...attachmentHandles.map(s => {
				return capturedAttachmentItem(s);
			}),
		],
		[attachmentHandles, attachments]
	);
	const addedKeys = useMemo(() => new Set(addedItems.map(item => item.key)), [addedItems]);
	const removedItems = useMemo<ComposerAttachmentItem[]>(
		() =>
			[
				...removedAttachments.map(s => {
					return sourceAttachmentItem(s);
				}),
				...removedAttachmentHandles.map(s => {
					return capturedAttachmentItem(s);
				}),
			].filter(item => !addedKeys.has(item.key)),
		[addedKeys, removedAttachmentHandles, removedAttachments]
	);

	const normalizedQuery = query.trim().toLocaleLowerCase();
	const hasQuery = normalizedQuery.length > 0;
	const rankItems = (items: ComposerAttachmentItem[]) =>
		items
			.map(item => ({ item, score: attachmentSearchScore(item, normalizedQuery) }))
			.filter(entry => entry.score >= 0)
			.toSorted((left, right) => right.score - left.score)
			.map(entry => entry.item);
	const filteredAddedItems = rankItems(addedItems);
	const filteredRemovedItems = rankItems(removedItems);

	const attachmentSummary = `${addedItems.length} added${
		removedItems.length > 0 ? ` · ${removedItems.length} not added` : ''
	}`;
	const headerMeta = hasQuery
		? `${filteredAddedItems.length} added · ${filteredRemovedItems.length} not added`
		: attachmentSummary;

	const renderAddedItem = (item: ComposerAttachmentItem, fullWidth: boolean) => {
		if (item.source === 'attachment') {
			return (
				<AttachmentChip
					attachment={item.attachment}
					onRemoveAttachment={onRemoveAttachment}
					onChangeAttachmentContentBlockMode={onChangeAttachmentContentBlockMode}
					fullWidth={fullWidth}
					disabled={disabled}
				/>
			);
		}

		return (
			<CapturedAttachmentHandleChip
				handle={item.handle}
				onRemove={onRemoveAttachmentHandle}
				fullWidth={fullWidth}
				disabled={disabled}
			/>
		);
	};

	const restoreItems = (items: ComposerAttachmentItem[]) => {
		const sourceAttachments = items.flatMap(item => (item.source === 'attachment' ? [item.attachment] : []));
		const handles = items.flatMap(item => (item.source === 'handle' ? [item.handle] : []));

		if (sourceAttachments.length > 0) {
			onRestoreAttachments(sourceAttachments);
		}
		if (handles.length > 0) {
			onRestoreAttachmentHandles(handles);
		}
	};

	if (addedItems.length === 0 && removedItems.length === 0) {
		return null;
	}

	if (addedItems.length === 1 && removedItems.length === 0) {
		return <div className="relative shrink-0">{renderAddedItem(addedItems[0], false)}</div>;
	}

	return (
		<div className="relative shrink-0" data-attachment-chip="attachments-group">
			<div className="flex items-center gap-1">
				<MenuButton
					store={menu}
					className={`${actionTriggerChipButtonClasses} ${
						open ? 'border-base-300 bg-base-300/60' : 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15'
					}`}
					aria-label="Show added attachments"
				>
					<ActionTriggerChipContent
						className="text-base-content"
						icon={<LuPaperclip size={14} />}
						label="Attachments"
						secondaryLabel={attachmentSummary}
						open={open}
					/>
				</MenuButton>

				<button
					type="button"
					className={actionTriggerChipRemoveButtonClasses}
					disabled={disabled}
					onClick={() => {
						menu.hide();
						onClearAttachmentChoices();
					}}
					title="Clear all standalone attachment choices"
					aria-label="Clear all standalone attachment choices"
				>
					<LuX size={14} />
				</button>
			</div>

			<ActionTriggerMenu store={menu}>
				<ActionTriggerMenuHeader>
					<SearchableMenuInput
						open={open}
						query={query}
						onQueryChange={setQuery}
						placeholder="Search added and not-added files, links, and captured attachments…"
						onEscape={() => {
							menu.hide();
						}}
					/>
					<div className={actionTriggerMenuHeaderRowClasses}>
						<div className="min-w-0 flex-1 truncate text-xs font-semibold">Attachments</div>
						<span className={actionTriggerMenuMetaClasses}>{headerMeta}</span>
					</div>
				</ActionTriggerMenuHeader>

				{removedItems.length > 0 ? (
					<ActionTriggerMenuBody className="space-y-2">
						{hasQuery ? (
							<div className="flex flex-wrap gap-2 px-1">
								<button
									type="button"
									className="btn btn-xs rounded-lg"
									disabled={disabled || filteredRemovedItems.length === 0}
									onClick={() => {
										restoreItems(filteredRemovedItems);
									}}
									title="Restore matching attachments"
								>
									<LuPlus size={12} />
									Add matches ({filteredRemovedItems.length})
								</button>
							</div>
						) : null}

						<details
							className="border-base-300 rounded-xl border p-1"
							open={removedOpen}
							onToggle={event => {
								setRemovedOpen(event.currentTarget.open);
							}}
						>
							<summary className="hover:bg-base-200 flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1 text-xs font-semibold">
								{removedOpen ? <LuChevronDown size={13} /> : <LuChevronUp size={13} />}
								<span>Not added</span>
								<span className="text-base-content/60 ml-auto text-[11px]">
									{hasQuery
										? `${filteredRemovedItems.length}/${removedItems.length} shown`
										: `${removedItems.length} attachment${removedItems.length === 1 ? '' : 's'}`}
								</span>
							</summary>

							<div className="mt-1 space-y-1">
								{filteredRemovedItems.map(item => {
									const label = attachmentItemLabel(item);

									return (
										<div
											key={item.key}
											className="bg-base-200/60 flex items-center gap-2 rounded-xl px-2 py-1"
											title={attachmentItemTitle(item)}
										>
											<LuPaperclip className="shrink-0" size={14} />
											<span className="min-w-0 flex-1 truncate text-xs">{label}</span>
											{item.source === 'handle' ? <span className="badge badge-ghost badge-xs">Captured</span> : null}
											<button
												type="button"
												className="btn btn-ghost btn-xs shrink-0 rounded-lg"
												disabled={disabled}
												onClick={() => {
													restoreItems([item]);
												}}
												title="Attach this item again"
												aria-label={`Attach ${label} again`}
											>
												<LuPlus size={13} />
												Add
											</button>
										</div>
									);
								})}

								{filteredRemovedItems.length === 0 ? (
									<div className="text-base-content/60 p-2 text-xs">No not-added attachments match this search.</div>
								) : null}
							</div>
						</details>
					</ActionTriggerMenuBody>
				) : null}

				<ComposerDropdownSelectedPanel
					label="Added attachments"
					ariaLabel="Added attachments"
					separatorBefore={removedItems.length > 0}
					isEmpty={filteredAddedItems.length === 0}
					emptyLabel={
						hasQuery
							? 'No added attachments match this search. Clear the search to review all added items.'
							: 'No attachments are currently added. Choose Add on a not-added item above to include it.'
					}
					help="Added attachments are sent with this message. Removed choices remain available until you send or clear this standalone attachment set."
					summary={
						addedItems.length > 0 ? (
							<span>
								{hasQuery ? `${filteredAddedItems.length}/${addedItems.length} shown` : `${addedItems.length} added`}
							</span>
						) : undefined
					}
				>
					{filteredAddedItems.map(item => (
						<MenuItem
							key={item.key}
							store={menu}
							hideOnClick={false}
							className="data-active-item:bg-base-200 rounded-xl"
						>
							{renderAddedItem(item, true)}
						</MenuItem>
					))}
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>
		</div>
	);
}
