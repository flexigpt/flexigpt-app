import type { RefObject } from 'react';
import { useEffect } from 'react';

import { attachmentsDropAppAPI } from '@/appsdk/app/spec/appapi';

import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/spec/attachment';

interface UseAttachmentsDropTargetArgs {
	selectedTabIdRef: RefObject<string>;
	tabExists: (tabId: string) => boolean;
	tryApplyDropToTab: (tabId: string, payload: AttachmentsDroppedPayload) => boolean;
	queuePendingDrop: (tabId: string, payload: AttachmentsDroppedPayload) => void;
	flushPendingDrops: () => void;
}

export function useAttachmentsDropTarget({
	selectedTabIdRef,
	tabExists,
	tryApplyDropToTab,
	queuePendingDrop,
	flushPendingDrops,
}: UseAttachmentsDropTargetArgs) {
	useEffect(() => {
		const unregister = attachmentsDropAppAPI.registerDropTarget((payload: AttachmentsDroppedPayload) => {
			const tabId = selectedTabIdRef.current;

			if (!tabId || !tabExists(tabId)) {
				// A drop must retain a valid owner. Never queue it under an
				// empty or disposed tab identity.
				return;
			}

			const applied = tryApplyDropToTab(tabId, payload);
			if (!applied) {
				queuePendingDrop(tabId, payload);
				window.setTimeout(() => {
					flushPendingDrops();
				}, 0);
			}
		});

		return unregister;
	}, [flushPendingDrops, queuePendingDrop, selectedTabIdRef, tabExists, tryApplyDropToTab]);
}
