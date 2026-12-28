import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';

import type { TabsPersistence } from '@/appsdk/app/components/tabs/tabs_persistence';
import type {
	TabPolicy,
	TabRecord,
	TabRemovalHandler,
	TabsRuntime,
	TabsSeed,
	TabsSnapshot,
} from '@/appsdk/app/components/tabs/tabs_runtime';
import { attachTabsPersistence, readTabsSeed } from '@/appsdk/app/components/tabs/tabs_persistence';
import { createTabsRuntime } from '@/appsdk/app/components/tabs/tabs_runtime';

export interface UseWorkspaceTabsOptions<T extends TabRecord> {
	/**
	 * Workspace policies are fixed for the lifetime of this hook instance.
	 */
	policy: TabPolicy<T>;

	/**
	 * Optional startup records if no valid persisted workspace is available.
	 */
	initial?: TabsSeed<T>;

	/**
	 * Optional persistence configuration.
	 *
	 * Remount the workspace when changing its storage scope.
	 */
	persistence?: TabsPersistence<T>;

	/**
	 * Called for explicit closes and automatic removals.
	 *
	 * Whole-workspace teardown remains application-owned.
	 */
	onRemove?: TabRemovalHandler<T>;
}

export type WorkspaceTabsController<T extends TabRecord> = TabsSnapshot<T> &
	Omit<TabsRuntime<T>, 'getSnapshot' | 'subscribe'>;

function createWorkspace<T extends TabRecord>({ policy, initial, persistence, onRemove }: UseWorkspaceTabsOptions<T>) {
	const restored = persistence ? readTabsSeed(persistence, policy.lru?.maxTabs) : undefined;
	let removalHandler = onRemove;

	const runtime = createTabsRuntime(policy, restored ?? initial, (tabId, tab) => {
		removalHandler?.(tabId, tab);
	});

	return {
		runtime,
		persistence,
		setRemovalHandler(handler: TabRemovalHandler<T> | undefined) {
			removalHandler = handler;
		},
	};
}

/**
 * Create a workspace once and expose immutable React snapshots together
 * with synchronous commands and current-value references.
 */
export function useWorkspaceTabs<T extends TabRecord>(options: UseWorkspaceTabsOptions<T>): WorkspaceTabsController<T> {
	const { onRemove } = options;
	const [workspace] = useState(() => createWorkspace(options));

	useLayoutEffect(() => {
		workspace.setRemovalHandler(onRemove);
	}, [workspace, onRemove]);

	const runtime = workspace.runtime;

	const snapshot = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);

	useEffect(() => {
		const config = workspace.persistence;

		if (!config) {
			return;
		}

		return attachTabsPersistence(runtime, config);
	}, [runtime, workspace.persistence]);

	return {
		tabs: snapshot.tabs,
		selectedTabId: snapshot.selectedTabId,
		visitedTabIds: snapshot.visitedTabIds,

		tabsRef: runtime.tabsRef,
		selectedTabIdRef: runtime.selectedTabIdRef,

		selectTab: runtime.selectTab,
		openNewTab: runtime.openNewTab,
		openTab: runtime.openTab,
		closeTab: runtime.closeTab,
		cycleTab: runtime.cycleTab,
		updateTab: runtime.updateTab,
	};
}
