const counters = {
	sessionSnapshots: 0,
	runtimeSessionHydrationReads: 0,
	runtimeSessionHydrationReadCoalesced: 0,
	runtimeSessionEventsReceived: 0,
	runtimeSessionEventsBuffered: 0,
	runtimeSessionEventsForwarded: 0,
	runtimeSessionStorePublishes: 0,
	runtimeSessionCursorGaps: 0,
	runtimeSessionCursorDuplicates: 0,
	runtimeResponseCursorDuplicates: 0,
	runtimeWorkflowCursorDuplicates: 0,
	runtimeResponseTextDeltas: 0,
	runtimeResponseThinkingDeltas: 0,
	runtimeResponseCompleted: 0,
	runtimeComposerConfigurationUpdates: 0,
	markdownInventoryPasses: 0,
	inventorySourceChanges: 0,
	patchParses: 0,
	storePublications: 0,
	runtimeCreations: 0,
	runtimePublications: 0,
	runtimeConfigurations: 0,
	pathPrepareCalls: 0,
	preparedSnapshotHits: 0,
	messageEvidenceParses: 0,
	backendReviews: 0,
	backendApplies: 0,
};

const gauges = {
	runtimeCacheEntries: 0,
	runtimeCacheSourceBytes: 0,
	runtimeSubscriptions: 0,
	runtimeSessionStores: 0,
	runtimeSessionObservers: 0,
	runtimeSessionBufferedEvents: 0,
	runtimeSessionStreamSources: 0,
};

let enabled = false;

export function countDiffDebugEvent(name: keyof typeof counters): void {
	if (enabled) {
		counters[name] += 1;
	}
}

export function setDiffDebugGauge(name: keyof typeof gauges, value: number): void {
	gauges[name] = value;
}

export function changeDiffDebugGauge(name: keyof typeof gauges, delta: number): void {
	gauges[name] += delta;
}

function resetCounters(): void {
	for (const name of Object.keys(counters) as Array<keyof typeof counters>) {
		counters[name] = 0;
	}
}

const diffDebug = Object.freeze({
	enable(): void {
		enabled = true;
		resetCounters();
	},
	disable(): void {
		enabled = false;
	},
	reset: resetCounters,
	snapshot() {
		return {
			enabled,
			counters: { ...counters },
			gauges: { ...gauges },
		};
	},
});

if (typeof window !== 'undefined') {
	Object.defineProperty(window, '__flexigptDiffDebug', {
		configurable: true,
		value: diffDebug,
	});
}
