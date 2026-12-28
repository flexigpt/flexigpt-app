import type { TabRecord, TabsRuntime, TabsSeed, TabsSnapshot } from '@/appsdk/app/components/tabs/tabs_runtime';

interface TabsStorage {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
}

export interface TabsPersistence<T extends TabRecord> {
	/**
	 * Must be unique to the application and workspace scope.
	 */
	key: string;

	/**
	 * A version mismatch intentionally starts a fresh workspace.
	 */
	version: number;

	/**
	 * Explicit application-owned projection.
	 *
	 * Never return a complete runtime tab unless every property is
	 * intentionally safe and suitable for browser storage.
	 */
	encode: (tab: T) => Record<string, unknown>;

	/**
	 * Validate untrusted stored data and rebuild application defaults.
	 *
	 * Return null to discard an invalid record.
	 */
	decode: (tabId: string, data: Readonly<Record<string, unknown>>) => T | null;

	/**
	 * Defaults to localStorage.
	 *
	 * A custom implementation can use sessionStorage, memory, or a
	 * synchronous application-specific storage adapter.
	 */
	storage?: TabsStorage;

	debounceMs?: number;
}

interface PersistedTab {
	tabId: string;
	data: Record<string, unknown>;
}

interface PersistedWorkspace {
	v: number;
	selectedTabId: string;
	tabs: PersistedTab[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveStorage<T extends TabRecord>(config: TabsPersistence<T>): TabsStorage | undefined {
	if (config.storage) {
		return config.storage;
	}

	try {
		return typeof window === 'undefined' ? undefined : window.localStorage;
	} catch {
		// Access to localStorage itself can throw in restricted environments.
		return undefined;
	}
}

/**
 * Parse and validate the generic envelope.
 *
 * The application decoder independently validates every payload.
 */
function parseTabsSeed<T extends TabRecord>(
	raw: string,
	config: TabsPersistence<T>,
	maxTabs = Number.POSITIVE_INFINITY
): TabsSeed<T> | undefined {
	let parsed: unknown;

	try {
		parsed = JSON.parse(raw);
	} catch {
		return undefined;
	}

	if (!isRecord(parsed) || parsed.v !== config.version || !Array.isArray(parsed.tabs)) {
		return undefined;
	}

	const seen = new Set<string>();
	const tabs: T[] = [];

	for (const item of parsed.tabs) {
		if (tabs.length >= maxTabs) {
			break;
		}

		if (
			!isRecord(item) ||
			typeof item.tabId !== 'string' ||
			!item.tabId.trim() ||
			seen.has(item.tabId) ||
			!isRecord(item.data)
		) {
			continue;
		}

		try {
			const tab = config.decode(item.tabId, item.data);

			if (!tab || tab.tabId !== item.tabId) {
				continue;
			}

			seen.add(tab.tabId);
			tabs.push(tab);
		} catch {
			// One invalid application record must not discard valid siblings.
		}
	}

	if (tabs.length === 0) {
		return undefined;
	}

	const selectedTabId =
		typeof parsed.selectedTabId === 'string' && seen.has(parsed.selectedTabId) ? parsed.selectedTabId : tabs[0].tabId;

	return {
		tabs,
		selectedTabId,
	};
}

export function readTabsSeed<T extends TabRecord>(
	config: TabsPersistence<T>,
	maxTabs?: number
): TabsSeed<T> | undefined {
	try {
		const raw = resolveStorage(config)?.getItem(config.key);

		return raw ? parseTabsSeed(raw, config, maxTabs) : undefined;
	} catch {
		return undefined;
	}
}

/**
 * This function deliberately projects application state through encode.
 * It never spreads application tab records into the persisted envelope.
 */
function serializeTabs<T extends TabRecord>(snapshot: TabsSnapshot<T>, config: TabsPersistence<T>): string {
	const persisted: PersistedWorkspace = {
		v: config.version,
		selectedTabId: snapshot.selectedTabId,
		tabs: snapshot.tabs.map(tab => {
			const data = config.encode(tab);

			if (!isRecord(data)) {
				throw new Error('The tab persistence encoder must return an object.');
			}

			return {
				tabId: tab.tabId,
				data,
			};
		}),
	};

	return JSON.stringify(persisted);
}

/**
 * Start persistence for a mounted workspace.
 *
 * Persistence is based on the serialized projection, not the complete
 * runtime snapshot. Streaming updates that do not affect stored metadata
 * therefore do not continually restart the debounce timer.
 */
export function attachTabsPersistence<T extends TabRecord>(
	runtime: TabsRuntime<T>,
	config: TabsPersistence<T>
): () => void {
	const storage = resolveStorage(config);

	if (!storage) {
		return () => {};
	}

	const debounceMs = Math.max(0, config.debounceMs ?? 250);

	let timer: ReturnType<typeof setTimeout> | undefined;
	let scheduledValue: string | undefined;
	let writtenValue: string | undefined;

	function cancelTimer(): void {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	}

	function getSerializedValue(): string | undefined {
		try {
			return serializeTabs(runtime.getSnapshot(), config);
		} catch {
			// An unavailable projection must not interrupt the UI runtime.
			return undefined;
		}
	}

	function flush(): void {
		cancelTimer();

		// Read again so pagehide and teardown always see synchronous changes.
		const value = getSerializedValue();

		if (value === undefined) {
			scheduledValue = undefined;
			return;
		}

		scheduledValue = value;

		if (value === writtenValue) {
			return;
		}

		try {
			storage?.setItem(config.key, value);
			writtenValue = value;
		} catch {
			// Storage can be unavailable or full.
			// Permit a later update or pagehide to retry.
			scheduledValue = undefined;
		}
	}

	function schedule(): void {
		const value = getSerializedValue();

		if (value === undefined) {
			cancelTimer();
			scheduledValue = undefined;
			return;
		}

		if (value === scheduledValue) {
			return;
		}

		cancelTimer();
		scheduledValue = value;

		if (value !== writtenValue) {
			timer = setTimeout(flush, debounceMs);
		}
	}

	const unsubscribe = runtime.subscribe(schedule);

	schedule();

	if (typeof window !== 'undefined') {
		window.addEventListener('pagehide', flush);
	}

	return () => {
		unsubscribe();

		if (typeof window !== 'undefined') {
			window.removeEventListener('pagehide', flush);
		}

		flush();
	};
}
