import type { ReactNode } from 'react';
import { memo, useLayoutEffect, useState } from 'react';

import type { MarkdownInventoryBridgeProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import type { ParsedInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import type { DiffPathCacheSnapshot } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { useDiffApplyController } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_controller';
import { DiffApplyModal } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_modal';
import { EMPTY_DIFF_PATH_CACHE } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { useConversationDiffPathReviewSource } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_review';
import {
	MessageDiffContext,
	MessageDiffStore,
	useMessageDiffScope,
	useMessageDiffSnapshot,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_store';

export interface MessageDiffScopeProps {
	messageID: string;
	source: string;
	isBusy: boolean;
	pathCache?: DiffPathCacheSnapshot;
	pathCacheReady?: boolean;
	children: ReactNode;
}

interface MessageDiffSessionProps {
	store: MessageDiffStore;
	blockID: string;
	parsed: ParsedInteractiveDiff;
	pathCache?: DiffPathCacheSnapshot;
	ownerID?: string;
}

interface ScopeSelection {
	messageID: string;
	settledSource: string | null;
	cacheKey: string;
	ownerID: string;
	store: MessageDiffStore;
}

/**
 * The configured Markdown renderer only needs the publisher.
 *
 * It does not subscribe to review progress, target changes, hunk
 * selections, or backend responses.
 */
export function MarkdownMessageDiffBridge({ children }: MarkdownInventoryBridgeProps) {
	const store = useMessageDiffScope();

	return children(store?.setSources);
}

const MessageDiffSession = memo(function MessageDiffSession({
	store,
	blockID,
	parsed,
	pathCache,
	ownerID,
}: MessageDiffSessionProps) {
	/*
	 * An application without an evidence scope must not accidentally
	 * reuse another application's manual targets or review results.
	 *
	 * Explicitly scoped conversations retain runtime caching.
	 */
	const runtimeKey = store.cacheKey ? `${store.cacheKey}:${blockID}` : undefined;

	const controller = useDiffApplyController(parsed, pathCache, runtimeKey, ownerID);

	useLayoutEffect(() => {
		store.publishController(blockID, controller);
	}, [blockID, controller, store]);

	return null;
});

function MessageDiffRuntime({ store, pathCache }: { store: MessageDiffStore; pathCache?: DiffPathCacheSnapshot }) {
	const snapshot = useMessageDiffSnapshot(store);

	const detailsController = snapshot.details ? store.getControllerForUI(snapshot.details.blockID) : undefined;

	return (
		<>
			{snapshot.blocks
				.filter(block => snapshot.activeBlockIDs.includes(block.id))
				.map(block =>
					block.parsed ? (
						<MessageDiffSession
							key={block.id}
							store={store}
							blockID={block.id}
							parsed={block.parsed}
							pathCache={snapshot.pathCache ?? pathCache}
							ownerID={store.cacheOwnerID || undefined}
						/>
					) : null
				)}

			{snapshot.details && detailsController && snapshot.targetsReady && !snapshot.isBusy ? (
				<DiffApplyModal
					isOpen
					onClose={store.closeDetails}
					controller={detailsController}
					focusFileID={snapshot.details.fileID}
				/>
			) : null}
		</>
	);
}

function createScopeSelection(
	messageID: string,
	settledSource: string | null,
	cacheKey: string,
	ownerID: string,
	pathCacheReady: boolean
): ScopeSelection {
	return {
		messageID,
		settledSource,
		cacheKey,
		ownerID,

		store: new MessageDiffStore(settledSource === null, pathCacheReady, cacheKey, ownerID),
	};
}

/**
 * One mounted scope owns one message inventory.
 *
 * Streaming tokens are not part of store identity. A settled source
 * replacement, message replacement, or evidence scope replacement is.
 */
export function MessageDiffScope({
	messageID,
	source,
	isBusy,
	pathCache,
	pathCacheReady = true,
	children,
}: MessageDiffScopeProps) {
	const settledSource = isBusy ? null : source;

	const pathSource = useConversationDiffPathReviewSource(messageID);

	const evidenceScope = pathSource?.scopeKey ?? pathCache?.scopeKey ?? '';

	const ownerID = pathSource?.ownerID ?? '';

	const cacheKey = evidenceScope ? JSON.stringify([evidenceScope, messageID]) : '';

	const controllerPathCache = pathSource ? EMPTY_DIFF_PATH_CACHE : pathCache;

	const [selection, setSelection] = useState(() =>
		createScopeSelection(messageID, settledSource, cacheKey, ownerID, pathCacheReady)
	);

	/*
	 * Readiness changes configure the existing store. They must not
	 * reset a completed review or an expanded patch inspection.
	 */
	if (
		selection.messageID !== messageID ||
		selection.settledSource !== settledSource ||
		selection.cacheKey !== cacheKey ||
		selection.ownerID !== ownerID
	) {
		setSelection(createScopeSelection(messageID, settledSource, cacheKey, ownerID, pathCacheReady));
	}

	const { store } = selection;

	/*
	 * Ownership and configuration have different lifetimes.
	 * Updating readiness must not dispose an active store.
	 */
	useLayoutEffect(() => {
		store.resume();

		return store.dispose;
	}, [store]);

	useLayoutEffect(() => {
		store.configure(isBusy, pathCacheReady, pathSource);

		if (!pathCacheReady) {
			store.cancel();
		}
	}, [isBusy, pathCacheReady, pathSource, store]);

	return (
		<MessageDiffContext.Provider value={store}>
			<MessageDiffRuntime store={store} pathCache={controllerPathCache} />

			{children}
		</MessageDiffContext.Provider>
	);
}
