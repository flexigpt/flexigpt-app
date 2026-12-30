import type { SetStateAction } from 'react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { attachmentAppAPI } from '@/appsdk/app/spec/appapi';
import { resolveStateUpdate } from '@/appsdk/app/lib/hook_utils';

import type {
	Attachment,
	AttachmentContentBlockMode,
	AttachmentDraftItem,
	AttachmentsDroppedPayload,
	DirectoryAttachmentsResult,
	DirectoryOverflowInfo,
	PathAttachmentsResult,
} from '@/appsdk/contexts/spec/attachment';
import type { AttachmentDraft, DirectoryAttachmentGroup } from '@/appsdk/contexts/spec/attachment_draft';
import {
	AttachmentKind,
	MAX_DIRECTORY_FILES_TO_SCAN,
	MAX_FILES_PER_DIRECTORY,
} from '@/appsdk/contexts/spec/attachment';
import {
	buildAttachmentDraftItemForLocalPath,
	buildAttachmentDraftItemForURL,
	isAttachmentMissing,
} from '@/appsdk/contexts/lib/attachment_draft_utils';
import { attachmentIdentityKey } from '@/appsdk/contexts/lib/attachment_identity';

function mergeUniqueStrings(existing: string[], incoming: string[]): string[] {
	if (incoming.length === 0) {
		return existing;
	}

	const seen = new Set(existing);
	const next = [...existing];
	let changed = false;

	for (const item of incoming) {
		if (seen.has(item)) {
			continue;
		}
		seen.add(item);
		next.push(item);
		changed = true;
	}

	return changed ? next : existing;
}

function mergeUniqueAttachments(
	existing: AttachmentDraftItem[],
	incoming: AttachmentDraftItem[]
): AttachmentDraftItem[] {
	if (incoming.length === 0) {
		return existing;
	}

	const seen = new Set(
		existing.map(a => {
			return attachmentIdentityKey(a);
		})
	);
	const next = [...existing];
	let changed = false;

	for (const attachment of incoming) {
		const key = attachmentIdentityKey(attachment);
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		next.push(attachment);
		changed = true;
	}

	return changed ? next : existing;
}

function mergeOverflowDirs(
	existing: DirectoryOverflowInfo[],
	incoming: DirectoryOverflowInfo[]
): DirectoryOverflowInfo[] {
	if (incoming.length === 0) {
		return existing;
	}

	const byDirPath = new Map<string, DirectoryOverflowInfo>();
	for (const item of existing) {
		byDirPath.set(item.dirPath, item);
	}

	let changed = false;
	for (const item of incoming) {
		const prev = byDirPath.get(item.dirPath);
		if (prev !== item) {
			changed = true;
		}
		byDirPath.set(item.dirPath, item);
	}

	if (!changed && byDirPath.size === existing.length) {
		return existing;
	}
	return [...byDirPath.values()];
}

function releaseOwnedKeysFromDirectoryGroups(
	groups: DirectoryAttachmentGroup[],
	keysToRelease: Set<string>
): DirectoryAttachmentGroup[] {
	let changed = false;

	const next = groups.map(group => {
		const ownedAttachmentKeys = group.ownedAttachmentKeys.filter(key => !keysToRelease.has(key));
		if (ownedAttachmentKeys.length === group.ownedAttachmentKeys.length) {
			return group;
		}

		changed = true;
		return {
			...group,
			ownedAttachmentKeys,
		};
	});

	return changed ? next : groups;
}

function moveAttachmentsToDirectoryRemoved(
	groups: DirectoryAttachmentGroup[],
	attachmentsByKey: ReadonlyMap<string, AttachmentDraftItem>
): DirectoryAttachmentGroup[] {
	let changed = false;

	const next = groups.map(group => {
		const removedForGroup = group.attachmentKeys.flatMap(key => {
			const attachment = attachmentsByKey.get(key);
			return attachment ? [attachment] : [];
		});

		if (removedForGroup.length === 0) {
			return group;
		}

		changed = true;
		const removedKeys = new Set(removedForGroup.map(attachment => attachmentIdentityKey(attachment)));

		return {
			...group,
			attachmentKeys: group.attachmentKeys.filter(key => !removedKeys.has(key)),
			ownedAttachmentKeys: group.ownedAttachmentKeys.filter(key => !removedKeys.has(key)),
			removedAttachments: mergeUniqueAttachments(group.removedAttachments ?? [], removedForGroup),
		};
	});

	return changed ? next : groups;
}

interface UseComposerAttachmentsArgs {
	isBusy: boolean;
	isInputLocked?: boolean;
	focusEditorAtEnd: () => void;
}

interface AttachPathsAsAttachmentsOptions {
	/**
	 * Allows an asynchronous caller, such as template insertion, to prevent a
	 * completed backend attachment admission from mutating a Composer that has
	 * become locked while the request was in flight.
	 */
	canApply?: () => boolean;
}

function assertPathAttachmentApplicationAllowed(options: AttachPathsAsAttachmentsOptions | undefined): void {
	if (options?.canApply && !options.canApply()) {
		throw new Error('Composer input became locked before attachments could be added.');
	}
}

interface UseComposerAttachmentsResult {
	attachments: AttachmentDraftItem[];
	removedStandaloneAttachments: AttachmentDraftItem[];
	directoryGroups: DirectoryAttachmentGroup[];
	attachFiles: () => Promise<void>;
	attachDirectory: () => Promise<void>;
	attachURL: (url: string) => Promise<void>;
	attachPathsAsAttachments: (
		paths: string[],
		maxFilesPerDir?: number,
		options?: AttachPathsAsAttachmentsOptions
	) => Promise<PathAttachmentsResult | undefined>;
	changeAttachmentMode: (att: AttachmentDraftItem, mode: AttachmentContentBlockMode) => void;
	removeAttachment: (att: AttachmentDraftItem) => void;
	removeDirectoryGroup: (groupId: string) => void;
	removeDirectoryAttachments: (groupId: string, attachments: AttachmentDraftItem[]) => void;
	restoreStandaloneAttachments: (attachments: AttachmentDraftItem[]) => void;
	restoreDirectoryAttachments: (groupId: string, attachments: AttachmentDraftItem[]) => void;
	removeOverflowDir: (groupId: string, dirPath: string) => void;
	applyAttachmentsDrop: (payload: AttachmentsDroppedPayload) => boolean;
	clearAttachments: () => void;
	captureAttachmentDraft: () => AttachmentDraft;
	restoreAttachmentDraft: (draft: AttachmentDraft) => void;
	ignoreMissingAttachments: () => void;
	clearStandaloneAttachments: () => void;
	loadAttachmentsFromMessage: (incomingAttachments: Attachment[] | null | undefined) => void;
}

export function useComposerAttachments({
	isBusy,
	isInputLocked = false,
	focusEditorAtEnd,
}: UseComposerAttachmentsArgs): UseComposerAttachmentsResult {
	const [attachments, setAttachmentsState] = useState<AttachmentDraftItem[]>([]);
	const [removedStandaloneAttachments, setRemovedStandaloneAttachmentsState] = useState<AttachmentDraftItem[]>([]);
	const [directoryGroups, setDirectoryGroupsState] = useState<DirectoryAttachmentGroup[]>([]);
	const attachmentsRef = useRef<AttachmentDraftItem[]>([]);
	const removedStandaloneAttachmentsRef = useRef<AttachmentDraftItem[]>([]);
	const directoryGroupsRef = useRef<DirectoryAttachmentGroup[]>([]);
	const draftVersionRef = useRef(0);
	const inputLockedRef = useRef(isInputLocked);

	useLayoutEffect(() => {
		inputLockedRef.current = isInputLocked;
		draftVersionRef.current += 1;
		return () => {
			inputLockedRef.current = true;
			draftVersionRef.current += 1;
		};
	}, [isInputLocked]);

	const captureRequest = useCallback(() => {
		const version = draftVersionRef.current;
		return () => !inputLockedRef.current && draftVersionRef.current === version;
	}, []);

	const setAttachments = useCallback((update: SetStateAction<AttachmentDraftItem[]>) => {
		const next = resolveStateUpdate(update, attachmentsRef.current);
		attachmentsRef.current = next;
		setAttachmentsState(prev => (prev === next ? prev : next));
	}, []);

	const setRemovedStandaloneAttachments = useCallback((update: SetStateAction<AttachmentDraftItem[]>) => {
		const next = resolveStateUpdate(update, removedStandaloneAttachmentsRef.current);
		removedStandaloneAttachmentsRef.current = next;
		setRemovedStandaloneAttachmentsState(prev => (prev === next ? prev : next));
	}, []);

	const setDirectoryGroups = useCallback((update: SetStateAction<DirectoryAttachmentGroup[]>) => {
		const next = resolveStateUpdate(update, directoryGroupsRef.current);
		directoryGroupsRef.current = next;
		setDirectoryGroupsState(prev => (prev === next ? prev : next));
	}, []);

	const clearAttachments = useCallback(() => {
		draftVersionRef.current += 1;
		setAttachments([]);
		setRemovedStandaloneAttachments([]);
		setDirectoryGroups([]);
	}, [setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]);

	const captureAttachmentDraft = useCallback(
		(): AttachmentDraft => ({
			attachments: structuredClone(attachmentsRef.current),
			removedStandaloneAttachments: structuredClone(removedStandaloneAttachmentsRef.current),
			directoryGroups: structuredClone(directoryGroupsRef.current),
		}),
		[]
	);

	const restoreAttachmentDraft = useCallback(
		(draft: AttachmentDraft) => {
			draftVersionRef.current += 1;
			const restored = structuredClone(draft);

			setAttachments(restored.attachments);
			setRemovedStandaloneAttachments(restored.removedStandaloneAttachments);
			setDirectoryGroups(restored.directoryGroups);
		},
		[setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]
	);

	const loadAttachmentsFromMessage = useCallback(
		(incomingAttachments: Attachment[] | null | undefined) => {
			draftVersionRef.current += 1;
			setRemovedStandaloneAttachments([]);
			setAttachments(() => {
				if (!incomingAttachments || incomingAttachments.length === 0) {
					return [];
				}
				const next: AttachmentDraftItem[] = [];
				const seen = new Set<string>();

				for (const att of incomingAttachments) {
					let ui: AttachmentDraftItem | undefined = undefined;

					if (att.kind === AttachmentKind.url) {
						if (att.urlRef) {
							ui = buildAttachmentDraftItemForURL(att);
						} else {
							continue;
						}
					} else if (att.kind === AttachmentKind.file || att.kind === AttachmentKind.image) {
						ui = buildAttachmentDraftItemForLocalPath(att);
					}

					if (!ui) {
						continue;
					}

					const key = attachmentIdentityKey(ui);
					if (seen.has(key)) {
						continue;
					}
					seen.add(key);
					next.push(ui);
				}
				return next;
			});

			// Persisted attachment references contain no frontend directory
			// provenance. Do not fabricate folder groups on reload; the composer
			// collection will aggregate these items as standalone attachments.
			setDirectoryGroups([]);
		},
		[setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]
	);

	const applyFileAttachments = useCallback(
		(results: Attachment[]) => {
			if (!results || results.length === 0) {
				return;
			}
			const keysToReleaseFromDirectoryOwnership = new Set<string>();
			const restoredStandaloneKeys = new Set<string>();
			setAttachments(prev => {
				const existing = new Set(
					prev.map(m => {
						return attachmentIdentityKey(m);
					})
				);
				const next: AttachmentDraftItem[] = [...prev];

				for (const r of results) {
					const att = buildAttachmentDraftItemForLocalPath(r);
					if (!att) {
						continue;
					}

					const key = attachmentIdentityKey(att);
					restoredStandaloneKeys.add(key);
					if (existing.has(key)) {
						// If the user explicitly attaches a file that already exists only because
						// it came from a directory selection, treat it as independently retained.
						keysToReleaseFromDirectoryOwnership.add(key);
						continue;
					}

					existing.add(key);
					next.push(att);
				}
				return next;
			});

			if (restoredStandaloneKeys.size > 0) {
				setRemovedStandaloneAttachments(prev =>
					prev.filter(attachment => !restoredStandaloneKeys.has(attachmentIdentityKey(attachment)))
				);
			}

			if (keysToReleaseFromDirectoryOwnership.size > 0) {
				setDirectoryGroups(prev => releaseOwnedKeysFromDirectoryGroups(prev, keysToReleaseFromDirectoryOwnership));
			}
		},
		[setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]
	);

	const applyDirectoryAttachments = useCallback(
		(result: DirectoryAttachmentsResult) => {
			if (!result || !result.dirPath) {
				return;
			}

			const { dirPath, attachments: dirAttachments, overflowDirs } = result;
			if (
				(!dirAttachments || dirAttachments.length === 0) &&
				(!overflowDirs || overflowDirs.length === 0) &&
				!result.hasMore
			) {
				return;
			}

			const folderLabel = dirPath.trim().split(/[\\/]/).pop() || dirPath.trim();
			const groupId = crypto.randomUUID?.() ?? `dir-${Date.now()}-${Math.random().toString(16).slice(2)}`;
			const nextOverflowDirs = overflowDirs ?? [];
			const existingGroup = directoryGroupsRef.current.find(group => group.dirPath === dirPath);
			const knownKeys = new Set(existingGroup?.attachmentKeys);
			for (const attachment of existingGroup?.removedAttachments ?? []) {
				knownKeys.add(attachmentIdentityKey(attachment));
			}

			const candidates: AttachmentDraftItem[] = [];
			const candidateKeys = new Set<string>();
			for (const resultAttachment of dirAttachments ?? []) {
				const attachment = buildAttachmentDraftItemForLocalPath(resultAttachment);
				if (!attachment) {
					continue;
				}

				const key = attachmentIdentityKey(attachment);
				if (candidateKeys.has(key) || knownKeys.has(key)) {
					continue;
				}
				candidateKeys.add(key);
				candidates.push(attachment);
			}

			const currentAttachedCount = existingGroup?.attachmentKeys.length ?? 0;
			const availableSlots = Math.max(0, MAX_FILES_PER_DIRECTORY - currentAttachedCount);
			const activeCandidates = candidates.slice(0, availableSlots);
			const removedCandidates = candidates.slice(availableSlots);
			const activeCandidateKeys = new Set(
				activeCandidates.map(a => {
					return attachmentIdentityKey(a);
				})
			);
			const attachmentKeysForGroup: string[] = [];
			const ownedAttachmentKeysForGroup: string[] = [];

			setAttachments(prev => {
				const existing = new Map<string, AttachmentDraftItem>();
				for (const att of prev) {
					existing.set(attachmentIdentityKey(att), att);
				}

				const added: AttachmentDraftItem[] = [];

				for (const att of activeCandidates) {
					const key = attachmentIdentityKey(att);
					attachmentKeysForGroup.push(key);

					if (!existing.has(key)) {
						existing.set(key, att);
						added.push(att);
						ownedAttachmentKeysForGroup.push(key);
					}
				}

				if (added.length === 0) {
					return prev;
				}
				return [...prev, ...added];
			});

			if (activeCandidateKeys.size > 0) {
				setRemovedStandaloneAttachments(prev =>
					prev.filter(attachment => !activeCandidateKeys.has(attachmentIdentityKey(attachment)))
				);
			}

			setDirectoryGroups(prev => {
				const existingIndex = prev.findIndex(group => group.dirPath === dirPath);

				if (existingIndex === -1) {
					const removedAttachments = removedCandidates;
					return [
						...prev,
						{
							id: groupId,
							dirPath,
							label: folderLabel,
							attachmentKeys: attachmentKeysForGroup,
							ownedAttachmentKeys: ownedAttachmentKeysForGroup,
							removedAttachments,
							overflowDirs: nextOverflowDirs,
							scannedFileCount: attachmentKeysForGroup.length + removedAttachments.length,
							hasMore: result.hasMore,
						},
					];
				}

				const exGroup = prev[existingIndex];
				const removedAttachments = mergeUniqueAttachments(exGroup.removedAttachments ?? [], removedCandidates);
				const attachmentKeys = mergeUniqueStrings(exGroup.attachmentKeys, attachmentKeysForGroup);
				const mergedGroup: DirectoryAttachmentGroup = {
					...exGroup,
					label: folderLabel,
					attachmentKeys,
					ownedAttachmentKeys: mergeUniqueStrings(exGroup.ownedAttachmentKeys, ownedAttachmentKeysForGroup),
					removedAttachments,
					overflowDirs: mergeOverflowDirs(exGroup.overflowDirs, nextOverflowDirs),
					scannedFileCount: attachmentKeys.length + removedAttachments.length,
					hasMore: exGroup.hasMore || result.hasMore,
				};

				if (
					mergedGroup.label === exGroup.label &&
					mergedGroup.attachmentKeys === exGroup.attachmentKeys &&
					mergedGroup.ownedAttachmentKeys === exGroup.ownedAttachmentKeys &&
					mergedGroup.overflowDirs === exGroup.overflowDirs &&
					mergedGroup.removedAttachments === exGroup.removedAttachments &&
					mergedGroup.scannedFileCount === exGroup.scannedFileCount &&
					mergedGroup.hasMore === exGroup.hasMore
				) {
					return prev;
				}

				const next = [...prev];
				next[existingIndex] = mergedGroup;
				return next;
			});
		},
		[setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]
	);

	const attachFiles = useCallback(async () => {
		const canApply = captureRequest();
		if (!canApply()) {
			return;
		}
		let results: Attachment[];
		try {
			results = await attachmentAppAPI.openMultipleFilesAsAttachments(true);
		} catch {
			return;
		}
		if (!canApply()) {
			return;
		}

		applyFileAttachments(results);
		focusEditorAtEnd();
	}, [applyFileAttachments, captureRequest, focusEditorAtEnd]);

	const attachDirectory = useCallback(async () => {
		const canApply = captureRequest();
		if (!canApply()) {
			return;
		}
		let result: DirectoryAttachmentsResult;
		try {
			result = await attachmentAppAPI.openDirectoryAsAttachments(MAX_DIRECTORY_FILES_TO_SCAN);
		} catch {
			// Backend canceled or errored; nothing to do.
			return;
		}
		if (!canApply()) {
			return;
		}

		applyDirectoryAttachments(result);
		focusEditorAtEnd();
	}, [applyDirectoryAttachments, captureRequest, focusEditorAtEnd]);

	const attachURL = useCallback(
		async (rawUrl: string) => {
			const trimmed = rawUrl.trim();
			const canApply = captureRequest();
			if (!trimmed || !canApply()) {
				return;
			}

			const bAtt = await attachmentAppAPI.openURLAsAttachment(trimmed);
			if (!bAtt || !canApply()) {
				return;
			}
			const att = buildAttachmentDraftItemForURL(bAtt);
			const key = attachmentIdentityKey(att);

			setAttachments(prev => {
				const existing = new Set(
					prev.map(a => {
						return attachmentIdentityKey(a);
					})
				);
				if (existing.has(key)) {
					return prev;
				}
				return [...prev, att];
			});
			setRemovedStandaloneAttachments(prev => prev.filter(attachment => attachmentIdentityKey(attachment) !== key));

			if (!isBusy) {
				focusEditorAtEnd();
			}
		},
		[captureRequest, focusEditorAtEnd, isBusy, setAttachments, setRemovedStandaloneAttachments]
	);

	const attachPathsAsAttachments = useCallback(
		async (
			paths: string[],
			maxFilesPerDir = MAX_DIRECTORY_FILES_TO_SCAN,
			options: AttachPathsAsAttachmentsOptions = {}
		) => {
			// Keep the exact backend-approved path value. In particular, do not
			// trim a valid filesystem name that happens to begin or end with
			// whitespace. Deduplication is exact for the same reason.
			const cleanPaths = [...new Set(paths.filter(path => path.trim().length > 0))];
			if (cleanPaths.length === 0) {
				return undefined;
			}

			const requestIsCurrent = captureRequest();
			const guardedOptions: AttachPathsAsAttachmentsOptions = {
				canApply: () => requestIsCurrent() && (options.canApply?.() ?? true),
			};
			assertPathAttachmentApplicationAllowed(guardedOptions);
			const result = await attachmentAppAPI.getPathsAsAttachments(cleanPaths, maxFilesPerDir);
			assertPathAttachmentApplicationAllowed(guardedOptions);

			applyFileAttachments(result.fileAttachments ?? []);
			for (const dirResult of result.dirAttachments ?? []) {
				applyDirectoryAttachments(dirResult);
			}

			if (!isBusy) {
				focusEditorAtEnd();
			}
			return result;
		},
		[applyDirectoryAttachments, applyFileAttachments, captureRequest, focusEditorAtEnd, isBusy]
	);

	const changeAttachmentMode = useCallback(
		(att: AttachmentDraftItem, newMode: AttachmentContentBlockMode) => {
			const targetKey = attachmentIdentityKey(att);
			setAttachments(prev => prev.map(a => (attachmentIdentityKey(a) === targetKey ? { ...a, mode: newMode } : a)));
			focusEditorAtEnd();
		},
		[focusEditorAtEnd, setAttachments]
	);

	const removeAttachment = useCallback(
		(att: AttachmentDraftItem) => {
			const targetKey = attachmentIdentityKey(att);
			const isStandaloneAttachment = !directoryGroupsRef.current.some(group =>
				group.ownedAttachmentKeys.includes(targetKey)
			);

			setAttachments(prev => prev.filter(a => attachmentIdentityKey(a) !== targetKey));
			if (isStandaloneAttachment) {
				setRemovedStandaloneAttachments(prev => mergeUniqueAttachments(prev, [att]));
			}

			// A global removal also moves the file into the "not attached" group
			// of every directory that referenced it.
			setDirectoryGroups(prevGroups => moveAttachmentsToDirectoryRemoved(prevGroups, new Map([[targetKey, att]])));
		},
		[setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]
	);

	const ignoreMissingAttachments = useCallback(() => {
		const missingByKey = new Map(
			attachmentsRef.current
				.filter(attachment => isAttachmentMissing(attachment))
				.map(attachment => [attachmentIdentityKey(attachment), attachment] as const)
		);
		if (missingByKey.size === 0) {
			return;
		}

		const directoryAttachmentKeys = new Set(directoryGroupsRef.current.flatMap(group => group.attachmentKeys));
		const missingStandaloneAttachments = [...missingByKey].flatMap(([key, attachment]) =>
			directoryAttachmentKeys.has(key) ? [] : [attachment]
		);

		setAttachments(previous => previous.filter(attachment => !missingByKey.has(attachmentIdentityKey(attachment))));

		if (missingStandaloneAttachments.length > 0) {
			setRemovedStandaloneAttachments(previous => mergeUniqueAttachments(previous, missingStandaloneAttachments));
		}

		setDirectoryGroups(previous => moveAttachmentsToDirectoryRemoved(previous, missingByKey));
		focusEditorAtEnd();
	}, [focusEditorAtEnd, setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]);

	const clearStandaloneAttachments = useCallback(() => {
		const directoryOwnedKeys = new Set<string>();
		for (const group of directoryGroupsRef.current) {
			for (const key of group.ownedAttachmentKeys) {
				directoryOwnedKeys.add(key);
			}
		}

		const activeStandaloneAttachments = attachmentsRef.current.filter(
			attachment => !directoryOwnedKeys.has(attachmentIdentityKey(attachment))
		);
		if (activeStandaloneAttachments.length > 0) {
			const attachmentsByKey = new Map<string, AttachmentDraftItem>();
			for (const attachment of activeStandaloneAttachments) {
				attachmentsByKey.set(attachmentIdentityKey(attachment), attachment);
			}

			setAttachments(prev => prev.filter(attachment => !attachmentsByKey.has(attachmentIdentityKey(attachment))));
			setDirectoryGroups(prevGroups => moveAttachmentsToDirectoryRemoved(prevGroups, attachmentsByKey));
		}

		setRemovedStandaloneAttachments([]);
	}, [setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]);

	const restoreStandaloneAttachments = useCallback(
		(attachmentsToRestore: AttachmentDraftItem[]) => {
			const requestedKeys = new Set(attachmentsToRestore.map(attachment => attachmentIdentityKey(attachment)));
			if (requestedKeys.size === 0) {
				return;
			}

			const restored = removedStandaloneAttachmentsRef.current.filter(attachment =>
				requestedKeys.has(attachmentIdentityKey(attachment))
			);
			if (restored.length === 0) {
				return;
			}

			const restoredKeys = new Set(restored.map(attachment => attachmentIdentityKey(attachment)));
			setAttachments(prev => mergeUniqueAttachments(prev, restored));
			setRemovedStandaloneAttachments(prev =>
				prev.filter(attachment => !restoredKeys.has(attachmentIdentityKey(attachment)))
			);
		},
		[setAttachments, setRemovedStandaloneAttachments]
	);

	const removeDirectoryAttachments = useCallback(
		(groupId: string, attachmentsToRemove: AttachmentDraftItem[]) => {
			const requestedByKey = new Map(attachmentsToRemove.map(att => [attachmentIdentityKey(att), att]));
			if (requestedByKey.size === 0) {
				return;
			}

			setDirectoryGroups(prevGroups => {
				const group = prevGroups.find(item => item.id === groupId);
				if (!group) {
					return prevGroups;
				}

				const activeKeys = new Set(group.attachmentKeys);
				const removed = [...requestedByKey].filter(([key]) => activeKeys.has(key));
				if (removed.length === 0) {
					return prevGroups;
				}

				const removedKeys = new Set(removed.map(([key]) => key));
				const ownedRemovedKeys = new Set(group.ownedAttachmentKeys.filter(key => removedKeys.has(key)));
				const keysToDeleteGlobally = new Set<string>();
				const ownershipTransfers = new Map<string, string[]>();

				for (const key of ownedRemovedKeys) {
					const recipient = prevGroups.find(item => item.id !== groupId && item.attachmentKeys.includes(key));
					if (recipient) {
						const transferred = ownershipTransfers.get(recipient.id) ?? [];
						transferred.push(key);
						ownershipTransfers.set(recipient.id, transferred);
					} else {
						keysToDeleteGlobally.add(key);
					}
				}

				if (keysToDeleteGlobally.size > 0) {
					setAttachments(prev => prev.filter(att => !keysToDeleteGlobally.has(attachmentIdentityKey(att))));
				}

				return prevGroups.map(item => {
					if (item.id === groupId) {
						return {
							...item,
							attachmentKeys: item.attachmentKeys.filter(key => !removedKeys.has(key)),
							ownedAttachmentKeys: item.ownedAttachmentKeys.filter(key => !removedKeys.has(key)),
							removedAttachments: mergeUniqueAttachments(
								item.removedAttachments ?? [],
								removed.map(([, att]) => att)
							),
						};
					}

					const transferredKeys = ownershipTransfers.get(item.id);
					if (!transferredKeys) {
						return item;
					}
					return {
						...item,
						ownedAttachmentKeys: mergeUniqueStrings(item.ownedAttachmentKeys, transferredKeys),
					};
				});
			});
		},
		[setAttachments, setDirectoryGroups]
	);

	const restoreDirectoryAttachments = useCallback(
		(groupId: string, attachmentsToRestore: AttachmentDraftItem[]) => {
			const requestedKeys = new Set(
				attachmentsToRestore.map(a => {
					return attachmentIdentityKey(a);
				})
			);
			if (requestedKeys.size === 0) {
				return;
			}

			setDirectoryGroups(prevGroups => {
				const groupIndex = prevGroups.findIndex(item => item.id === groupId);
				if (groupIndex === -1) {
					return prevGroups;
				}

				const group = prevGroups[groupIndex];
				const availableSlots = Math.max(0, MAX_FILES_PER_DIRECTORY - group.attachmentKeys.length);
				if (availableSlots === 0) {
					return prevGroups;
				}

				const restored = (group.removedAttachments ?? [])
					.filter(att => requestedKeys.has(attachmentIdentityKey(att)))
					.slice(0, availableSlots);
				if (restored.length === 0) {
					return prevGroups;
				}

				const restoredKeys = restored.map(a => attachmentIdentityKey(a));
				const restoredKeySet = new Set(restoredKeys);
				const globallyExisting = new Set(attachmentsRef.current.map(attachmentIdentityKey));

				setRemovedStandaloneAttachments(prev =>
					prev.filter(attachment => !restoredKeySet.has(attachmentIdentityKey(attachment)))
				);
				const newlyOwnedKeys = restoredKeys.filter(key => !globallyExisting.has(key));
				const attachmentsToAdd = restored.filter(att => !globallyExisting.has(attachmentIdentityKey(att)));

				if (attachmentsToAdd.length > 0) {
					setAttachments(prev => [...prev, ...attachmentsToAdd]);
				}

				const next = [...prevGroups];
				next[groupIndex] = {
					...group,
					attachmentKeys: mergeUniqueStrings(group.attachmentKeys, restoredKeys),
					ownedAttachmentKeys: mergeUniqueStrings(group.ownedAttachmentKeys, newlyOwnedKeys),
					removedAttachments: (group.removedAttachments ?? []).filter(
						att => !restoredKeySet.has(attachmentIdentityKey(att))
					),
				};
				return next;
			});
		},
		[setAttachments, setDirectoryGroups, setRemovedStandaloneAttachments]
	);

	const removeDirectoryGroup = useCallback(
		(groupId: string) => {
			setDirectoryGroups(prevGroups => {
				const groupToRemove = prevGroups.find(g => g.id === groupId);
				if (!groupToRemove) {
					return prevGroups;
				}

				const remainingGroups = prevGroups.filter(g => g.id !== groupId);

				const keysToDelete = new Set<string>();
				const ownershipTransfers = new Map<string, string[]>();

				for (const key of groupToRemove.ownedAttachmentKeys) {
					const recipient = remainingGroups.find(group => group.attachmentKeys.includes(key));
					if (!recipient) {
						keysToDelete.add(key);
						continue;
					}

					const transferred = ownershipTransfers.get(recipient.id) ?? [];
					transferred.push(key);
					ownershipTransfers.set(recipient.id, transferred);
				}

				if (keysToDelete.size > 0) {
					setAttachments(prevAttachments =>
						prevAttachments.filter(att => !keysToDelete.has(attachmentIdentityKey(att)))
					);
				}

				return remainingGroups.map(group => {
					const transferredKeys = ownershipTransfers.get(group.id);
					if (!transferredKeys) {
						return group;
					}
					return {
						...group,
						ownedAttachmentKeys: mergeUniqueStrings(group.ownedAttachmentKeys, transferredKeys),
					};
				});
			});
		},
		[setAttachments, setDirectoryGroups]
	);

	const removeOverflowDir = useCallback(
		(groupId: string, dirPath: string) => {
			setDirectoryGroups(prevGroups => {
				const updated = prevGroups.map(g =>
					g.id !== groupId
						? g
						: {
								...g,
								overflowDirs: g.overflowDirs.filter(od => od.dirPath !== dirPath),
							}
				);
				return updated.filter(
					g => g.attachmentKeys.length > 0 || g.removedAttachments.length > 0 || g.overflowDirs.length > 0
				);
			});
		},
		[setDirectoryGroups]
	);

	const applyAttachmentsDrop = useCallback(
		(payload: AttachmentsDroppedPayload) => {
			if (inputLockedRef.current) {
				return false;
			}
			applyFileAttachments(payload.files ?? []);
			for (const dir of payload.directories ?? []) {
				applyDirectoryAttachments(dir);
			}

			// Don’t steal focus while the tab is generating; just attach chips.
			if (!isBusy) {
				focusEditorAtEnd();
			}
			return true;
		},
		[applyDirectoryAttachments, applyFileAttachments, focusEditorAtEnd, isBusy]
	);

	return {
		attachments,
		removedStandaloneAttachments,
		directoryGroups,
		attachFiles,
		attachDirectory,
		attachURL,
		attachPathsAsAttachments,
		changeAttachmentMode,
		removeAttachment,
		removeDirectoryGroup,
		removeDirectoryAttachments,
		restoreStandaloneAttachments,
		restoreDirectoryAttachments,
		removeOverflowDir,
		applyAttachmentsDrop,
		clearAttachments,
		captureAttachmentDraft,
		restoreAttachmentDraft,
		ignoreMissingAttachments,
		clearStandaloneAttachments,
		loadAttachmentsFromMessage,
	};
}
