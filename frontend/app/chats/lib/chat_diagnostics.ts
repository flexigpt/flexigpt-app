import { appLogger } from '@/appsdk/app/spec/appapi';
import type { DiagnosticsConfig, IDiagnostics, IDiagnosticsControls } from '@/appsdk/app/lib/diagnostics';
import { createDiagnostics } from '@/appsdk/app/lib/diagnostics';

import { initializeSessionRuntimeDiagnostics } from '@/appsdk/sessions/lib/session_runtime_diagnostics';

/**
 * Chat-specific counters.
 *
 * Each counter is automatically initialized to zero.
 */
const chatCounters = [
	'sessionSnapshots',

	'legacyTurnReads',
	'legacyWorkflowSessionReads',

	// Session hydration and synchronization.
	'runtimeSessionHydrationReads',
	'runtimeSessionHydrationReadCoalesced',
	'runtimeSessionHydrations',
	'runtimeSessionResyncReads',
	'runtimeSessionResyncRequests',
	'runtimeSessionReadFailures',
	'runtimeSessionRecoveryFailures',
	'runtimeSessionInitializationsRetried',

	// Session event listeners.
	'runtimeSessionListenerFailures',

	// Response stream.
	'runtimeResponseStreamPublishes',
	'runtimeResponseStreamListenerFailures',

	// Execution state and tool results.
	'runtimeExecutionStateRegressions',
	'runtimeAppToolResultUpserts',

	// Session event processing.
	'runtimeSessionEventsReceived',
	'runtimeSessionEventsBuffered',
	'runtimeSessionStorePublishes',
	'runtimeSessionCursorGaps',
	'runtimeSessionCursorDuplicates',

	// Cursor tracking.
	'runtimeResponseCursorDuplicates',
	'runtimeWorkflowCursorDuplicates',

	// Response processing.
	'runtimeResponseTextDeltas',
	'runtimeResponseThinkingDeltas',
	'runtimeResponseCompleted',
	'runtimeResponseStateUpdates',
	'runtimeResponseStateRegressions',
	'runtimeResponseDeltaDuplicates',
	'runtimeResponseDeltaChunksBuffered',
	'runtimeResponseCommands',

	// Runtime updates.
	'runtimeExecutionUpdates',
	'runtimeConversationMessageUpserts',
	'runtimeComposerConfigurationUpdates',

	// Historical reads and publication boundaries.
	'runtimeHistoricalReuseReads',
	'runtimePublicationBoundaryFallbackReads',

	// Commands.
	'runtimeDestinationCommands',
	'runtimeCommandAttempts',
	'runtimeCommandCoalesced',
	'runtimeCommandReceipts',
	'runtimeCommandRejected',
	'runtimeCommandUnknownOutcomes',

	// Queries and deletions.
	'runtimeTriggerReads',
	'runtimeSearchDeletions',

	// Session replay.
	'runtimeSessionReplayRecoveries',
	'runtimeSessionReplayFallbackReads',
] as const;

/**
 * Chat-specific gauges.
 */
const chatGauges = [
	'runtimeSessionStores',
	'runtimeSessionBufferedEvents',
	'runtimeSessionStreamSources',
	'runtimePendingCommands',
] as const;

/**
 * Chat-specific diagnostics configuration.
 *
 * Debug recording, frontend tracing, frontend errors, and backend
 * logging are independently configurable.
 */
const chatDiagnosticsConfig: DiagnosticsConfig = {
	scope: 'chat',

	windowProperty: '__flexigptChatDebug',

	debugEnabled: false,

	maxEvents: 256,
	maxEventFieldLength: 512,

	frontendTraceEnabled: false,
	frontendErrorEnabled: true,

	backendLogEnabled: false,

	traceLabel: '### chat trace',
	errorLabel: '### chat error',
};

type ChatDiagnosticsInitializationOptions = Pick<
	DiagnosticsConfig,
	'debugEnabled' | 'frontendTraceEnabled' | 'frontendErrorEnabled' | 'backendLogEnabled'
>;

/**
 * Counter and gauge names are derived from their definitions.
 */
type ChatCounter = (typeof chatCounters)[number];

type ChatGauge = (typeof chatGauges)[number];

/**
 * Complete chat diagnostics interface.
 */
export type ChatDiagnostics = IDiagnostics<ChatCounter, ChatGauge>;

/**
 * Browser debugging controls.
 */
type ChatDiagnosticsControls = IDiagnosticsControls<ChatCounter, ChatGauge>;

/**
 * Shared chat diagnostics instance.
 *
 * Created once when this module is initialized.
 *
 * The backend logger can be injected during application startup.
 */
const chatDiagnosticsInstance = createDiagnostics({
	counters: chatCounters,
	gauges: chatGauges,
	config: chatDiagnosticsConfig,
});

export const chatDiagnostics: ChatDiagnostics = chatDiagnosticsInstance;

/**
 * Optional browser-global typing for developer tools and tests.
 */
declare global {
	interface Window {
		readonly __flexigptChatDebug?: ChatDiagnosticsControls;
	}
}

/**
 * Apply startup diagnostic settings and connect the backend logger.
 *
 * Call this during application startup after the application API has
 * initialized its logger.
 */
export function initializeChatDiagnostics(options: ChatDiagnosticsInitializationOptions): void {
	chatDiagnosticsInstance.configureRuntimeOptions(options);
	chatDiagnosticsInstance.setBackendLogger(appLogger);
	initializeSessionRuntimeDiagnostics(options);
}
