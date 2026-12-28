/**
 * Application-owned tab state must provide a stable UI identity.
 *
 * The tab identity is independent of any backend resource identity.
 */
export interface TabRecord {
	readonly tabId: string;
}

/**
 * Supplying this policy explicitly enables automatic LRU eviction.
 *
 * Applications with unsaved documents should normally omit this policy
 * unless their application state is safely recoverable.
 */
interface TabLRUPolicy<T extends TabRecord> {
	maxTabs: number;

	/**
	 * Prefer evicting idle tabs.
	 *
	 * Busy tabs remain eligible if no idle candidate exists.
	 */
	isBusy?: (tab: T) => boolean;
}

export interface TabPolicy<T extends TabRecord> {
	/**
	 * Must return a new tab with a unique, stable ID.
	 *
	 * When isScratch is supplied, the new tab must satisfy isScratch.
	 */
	createTab: () => T;

	/**
	 * When supplied, maintain exactly one scratch tab at the end.
	 *
	 * Otherwise new-tab operations create independent tabs.
	 */
	isScratch?: (tab: T) => boolean;

	/**
	 * Omit for an unlimited workspace without automatic eviction.
	 */
	lru?: TabLRUPolicy<T>;
}

export interface TabsSeed<T extends TabRecord> {
	tabs: readonly T[];
	selectedTabId?: string;
}

export interface TabsSnapshot<T extends TabRecord> {
	/**
	 * Treat this array and its records as immutable.
	 */
	tabs: T[];

	selectedTabId: string;

	/**
	 * Tabs that have been selected at least once since initialization.
	 *
	 * Applications can use this to implement lazy, retained panel mounting.
	 */
	visitedTabIds: ReadonlySet<string>;
}

interface CurrentValue<T> {
	readonly current: T;
}

type TabUpdater<T extends TabRecord> = (previous: T) => T;

export type TabRemovalHandler<T extends TabRecord> = (tabId: string, tab: T) => void;

export interface TabsRuntime<T extends TabRecord> {
	getSnapshot: () => TabsSnapshot<T>;

	subscribe: (listener: () => void) => () => void;

	tabsRef: CurrentValue<T[]>;
	selectedTabIdRef: CurrentValue<string>;

	selectTab: (tabId: string) => void;

	/**
	 * Select the existing scratch tab or create an independent new tab.
	 */
	openNewTab: () => string;

	/**
	 * Open a supplied tab or select it if its tabId is already open.
	 */
	openTab: (tab: T) => string;

	closeTab: (tabId: string) => void;

	cycleTab: (delta: number) => void;

	updateTab: (tabId: string, updater: TabUpdater<T>) => void;
}

interface NormalizedTabs<T extends TabRecord> {
	tabs: T[];
	selectedTabId: string;
}

function validatePolicy<T extends TabRecord>(policy: TabPolicy<T>): void {
	if (!policy.lru) {
		return;
	}

	const minimum = policy.isScratch ? 2 : 1;

	if (!Number.isSafeInteger(policy.lru.maxTabs) || policy.lru.maxTabs < minimum) {
		throw new Error(`The tab limit must be an integer greater than or equal to ${minimum}.`);
	}
}

function validateTabId(tabId: string): void {
	if (typeof tabId !== 'string' || !tabId.trim()) {
		throw new Error('A tab must have a non-empty tabId.');
	}
}

function createNewRecord<T extends TabRecord>(policy: TabPolicy<T>, existing: readonly T[]): T {
	const created = policy.createTab();

	validateTabId(created.tabId);

	if (existing.some(tab => tab.tabId === created.tabId)) {
		throw new Error(`The tab factory returned a duplicate tabId: ${created.tabId}`);
	}

	if (policy.isScratch && !policy.isScratch(created)) {
		throw new Error('The tab factory must return a scratch tab when a scratch policy is configured.');
	}

	return created;
}

function pickEvictionCandidate<T extends TabRecord>(
	tabs: readonly T[],
	activeId: string,
	lastActivated: ReadonlyMap<string, number>,
	policy: TabPolicy<T>
): T | undefined {
	const eligible = tabs.filter(tab => tab.tabId !== activeId && !policy.isScratch?.(tab));

	const isBusy = policy.lru?.isBusy;
	const idle = isBusy ? eligible.filter(tab => !isBusy(tab)) : eligible;
	const candidates = idle.length > 0 ? idle : eligible;

	let oldest: T | undefined;
	let oldestActivation = Number.POSITIVE_INFINITY;

	for (const tab of candidates) {
		const activation = lastActivated.get(tab.tabId) ?? 0;

		if (!oldest || activation < oldestActivation) {
			oldest = tab;
			oldestActivation = activation;
		}
	}

	return oldest;
}

function normalizeTabs<T extends TabRecord>(
	source: readonly T[],
	preferredId: string | undefined,
	lastActivated: ReadonlyMap<string, number>,
	policy: TabPolicy<T>
): NormalizedTabs<T> {
	let tabs = [...source];

	const ids = new Set<string>();

	for (const tab of tabs) {
		validateTabId(tab.tabId);

		if (ids.has(tab.tabId)) {
			throw new Error(`Duplicate tabId: ${tab.tabId}`);
		}

		ids.add(tab.tabId);
	}

	const isScratch = policy.isScratch;

	if (isScratch) {
		const scratchTabs = tabs.filter(t => {
			return isScratch(t);
		});

		const retainedScratch =
			scratchTabs.find(tab => tab.tabId === preferredId) ?? scratchTabs.at(-1) ?? createNewRecord(policy, tabs);

		tabs = [...tabs.filter(tab => !isScratch(tab)), retainedScratch];
	} else if (tabs.length === 0) {
		tabs = [createNewRecord(policy, tabs)];
	}

	const selectedTabId = preferredId && tabs.some(tab => tab.tabId === preferredId) ? preferredId : tabs[0].tabId;

	if (policy.lru) {
		while (tabs.length > policy.lru.maxTabs) {
			const victim = pickEvictionCandidate(tabs, selectedTabId, lastActivated, policy);

			if (!victim) {
				throw new Error('The configured tab limit cannot be satisfied.');
			}

			tabs = tabs.filter(tab => tab.tabId !== victim.tabId);
		}
	}

	return {
		tabs,
		selectedTabId,
	};
}

/**
 * Creates one isolated workspace runtime.
 *
 * No resources or state are shared between workspace instances.
 *
 * Update callbacks must be pure and return a new record when state changes.
 * Removal callbacks are only issued for records previously published by
 * this runtime, not discarded startup records.
 */
export function createTabsRuntime<T extends TabRecord>(
	policy: TabPolicy<T>,
	initial?: TabsSeed<T>,
	onRemove?: TabRemovalHandler<T>
): TabsRuntime<T> {
	validatePolicy(policy);

	const listeners = new Set<() => void>();
	const lastActivated = new Map<string, number>();

	// A monotonic sequence avoids timestamp collisions during rapid changes.
	let activationSequence = 0;

	const initialState = normalizeTabs(initial?.tabs ?? [], initial?.selectedTabId, lastActivated, policy);

	lastActivated.set(initialState.selectedTabId, ++activationSequence);

	let snapshot: TabsSnapshot<T> = {
		...initialState,
		visitedTabIds: new Set([initialState.selectedTabId]),
	};

	const tabsRef: CurrentValue<T[]> = {
		get current() {
			return snapshot.tabs;
		},
	};

	const selectedTabIdRef: CurrentValue<string> = {
		get current() {
			return snapshot.selectedTabId;
		},
	};

	function getSnapshot(): TabsSnapshot<T> {
		return snapshot;
	}

	function subscribe(listener: () => void): () => void {
		listeners.add(listener);

		return () => {
			listeners.delete(listener);
		};
	}

	function publish(): void {
		for (const listener of listeners) {
			listener();
		}
	}

	function selectTab(tabId: string): void {
		if (!snapshot.tabs.some(tab => tab.tabId === tabId)) {
			return;
		}

		lastActivated.set(tabId, ++activationSequence);

		if (snapshot.selectedTabId === tabId) {
			return;
		}

		const visitedTabIds = snapshot.visitedTabIds.has(tabId)
			? snapshot.visitedTabIds
			: new Set([...snapshot.visitedTabIds, tabId]);

		snapshot = {
			...snapshot,
			selectedTabId: tabId,
			visitedTabIds,
		};

		publish();
	}

	function commit(nextTabs: readonly T[], preferredId = snapshot.selectedTabId): void {
		const previous = snapshot;

		const normalized = normalizeTabs(nextTabs, preferredId, lastActivated, policy);

		const retainedIds = new Set(normalized.tabs.map(tab => tab.tabId));
		const previousIds = new Set(previous.tabs.map(tab => tab.tabId));

		const removed = previous.tabs.filter(tab => !retainedIds.has(tab.tabId));

		for (const tab of removed) {
			lastActivated.delete(tab.tabId);
		}

		for (const tab of normalized.tabs) {
			if (!previousIds.has(tab.tabId)) {
				lastActivated.set(tab.tabId, ++activationSequence);
			}
		}

		if (normalized.selectedTabId !== previous.selectedTabId) {
			lastActivated.set(normalized.selectedTabId, ++activationSequence);
		}

		let visitedTabIds = previous.visitedTabIds;

		if (removed.length > 0) {
			const retained = new Set([...previous.visitedTabIds].filter(id => retainedIds.has(id)));

			if (retained.size !== previous.visitedTabIds.size) {
				visitedTabIds = retained;
			}
		}

		if (!visitedTabIds.has(normalized.selectedTabId)) {
			visitedTabIds = new Set([...visitedTabIds, normalized.selectedTabId]);
		}

		// Publish the new ownership state before disposing removed resources.
		// Late callbacks can no longer locate a removed tab.
		snapshot = {
			...normalized,
			visitedTabIds,
		};

		let removalFailed = false;
		let removalError: unknown;

		for (const tab of removed) {
			try {
				onRemove?.(tab.tabId, tab);
			} catch (error) {
				if (!removalFailed) {
					removalFailed = true;
					removalError = error;
				}
			}
		}

		publish();

		if (removalFailed) {
			throw removalError;
		}
	}

	function openTab(tab: T): string {
		validateTabId(tab.tabId);

		const existing = snapshot.tabs.find(current => current.tabId === tab.tabId);

		if (existing) {
			selectTab(existing.tabId);
			return existing.tabId;
		}

		commit([...snapshot.tabs, tab], tab.tabId);

		return tab.tabId;
	}

	function openNewTab(): string {
		const isScratch = policy.isScratch;
		const existing = isScratch ? snapshot.tabs.find(isScratch) : undefined;

		if (existing) {
			selectTab(existing.tabId);
			return existing.tabId;
		}

		return openTab(createNewRecord(policy, snapshot.tabs));
	}

	function closeTab(tabId: string): void {
		const current = snapshot.tabs;
		const index = current.findIndex(tab => tab.tabId === tabId);

		if (index < 0) {
			return;
		}

		const preferredId =
			snapshot.selectedTabId === tabId
				? (current[index - 1]?.tabId ?? current[index + 1]?.tabId)
				: snapshot.selectedTabId;

		const next = current.filter(tab => tab.tabId !== tabId);

		commit(next, preferredId);
	}

	function cycleTab(delta: number): void {
		if (!Number.isSafeInteger(delta)) {
			return;
		}

		const current = snapshot.tabs;
		const count = current.length;

		const index = current.findIndex(tab => tab.tabId === snapshot.selectedTabId);

		const nextIndex = (((index + (delta % count)) % count) + count) % count;

		selectTab(current[nextIndex].tabId);
	}

	function updateTab(tabId: string, updater: TabUpdater<T>): void {
		const current = snapshot.tabs;
		const index = current.findIndex(tab => tab.tabId === tabId);

		// Async work can legitimately finish after a tab was closed.
		if (index < 0) {
			return;
		}

		const previous = current[index];
		const updated = updater(previous);

		if (updated === previous) {
			return;
		}

		if (updated.tabId !== tabId) {
			throw new Error('A tab updater cannot change tabId.');
		}

		const next = [...current];
		next[index] = updated;

		commit(next);
	}

	return {
		getSnapshot,
		subscribe,
		tabsRef,
		selectedTabIdRef,
		selectTab,
		openNewTab,
		openTab,
		closeTab,
		cycleTab,
		updateTab,
	};
}
