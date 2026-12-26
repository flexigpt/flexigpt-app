const counters = {
	sessionSnapshots: 0,
	runtimeSessionHydrationReads: 0,
	runtimeSessionHydrationReadCoalesced: 0,
	runtimeSessionHydrations: 0,
	runtimeSessionResyncReads: 0,
	runtimeSessionResyncRequests: 0,
	runtimeSessionReadFailures: 0,
	runtimeSessionRecoveryFailures: 0,
	runtimeSessionInitializationsRetried: 0,
	runtimeSessionInvalidEvents: 0,
	runtimeSessionListenerFailures: 0,
	runtimeSessionBridgeAttaches: 0,
	runtimeSessionBridgeDetaches: 0,
	runtimeSessionBridgeReattachments: 0,
	runtimeResponseStreamPublishes: 0,
	runtimeResponseStreamListenerFailures: 0,
	runtimeExecutionStateRegressions: 0,
	runtimeAppToolResultUpserts: 0,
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
	runtimeResponseStateUpdates: 0,
	runtimeResponseStateRegressions: 0,
	runtimeResponseDeltaDuplicates: 0,
	runtimeResponseDeltaChunksBuffered: 0,
	runtimeResponseCommands: 0,
	runtimeExecutionUpdates: 0,
	runtimeConversationMessageUpserts: 0,
	runtimeComposerConfigurationUpdates: 0,
	runtimeHistoricalReuseReads: 0,
	runtimePublicationBoundaryFallbackReads: 0,
	runtimeDestinationCommands: 0,
	runtimeCommandAttempts: 0,
	runtimeCommandCoalesced: 0,
	runtimeCommandReceipts: 0,
	runtimeCommandRejected: 0,
	runtimeCommandUnknownOutcomes: 0,
	runtimeTriggerReads: 0,
	runtimeSearchDeletions: 0,
	runtimeSessionReplayRecoveries: 0,
	runtimeSessionReplayFallbackReads: 0,
	legacyTurnReads: 0,
	legacyWorkflowSessionReads: 0,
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
	runtimePendingCommands: 0,
};

interface DebugEvent {
	event: string;
	at: string;
	fields: Record<string, string | number | boolean | null>;
}

const MAX_EVENTS = 256;
const events: DebugEvent[] = [];
const eventCounts = new Map<string, number>();
let enabled = false;

export function countChatDebugEvent(name: keyof typeof counters): void {
	if (enabled) {
		counters[name] += 1;
	}
}

export function setChatDebugGauge(name: keyof typeof gauges, value: number): void {
	gauges[name] = value;
}

export function changeChatDebugGauge(name: keyof typeof gauges, delta: number): void {
	gauges[name] += delta;
}

/**
 * Bounded diagnostic metadata only. Callers must not pass message bodies,
 * prompts, attachment content, credentials, or complete configurations.
 */
export function recordChatDebugEvent(event: string, fields: Record<string, unknown>): void {
	if (!enabled) {
		return;
	}
	const safe: DebugEvent['fields'] = {};
	for (const [key, value] of Object.entries(fields)) {
		if (typeof value === 'string') {
			safe[key] = value.slice(0, 512);
		} else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
			safe[key] = value;
		}
	}
	eventCounts.set(event, (eventCounts.get(event) ?? 0) + 1);
	events.push({ event, at: new Date().toISOString(), fields: safe });
	if (events.length > MAX_EVENTS) {
		events.splice(0, events.length - MAX_EVENTS);
	}
}

function reset(): void {
	for (const name of Object.keys(counters) as Array<keyof typeof counters>) {
		counters[name] = 0;
	}
	events.length = 0;
	eventCounts.clear();
}

const chatDebug = Object.freeze({
	enable(): void {
		enabled = true;
		reset();
	},
	disable(): void {
		enabled = false;
	},
	reset,
	snapshot() {
		return {
			enabled,
			counters: { ...counters },
			gauges: { ...gauges },
			eventCounts: Object.fromEntries(eventCounts),
			events: events.map(event => ({ ...event, fields: { ...event.fields } })),
		};
	},
});

if (typeof window !== 'undefined') {
	Object.defineProperty(window, '__flexigptChatDebug', {
		configurable: true,
		value: chatDebug,
	});
}
