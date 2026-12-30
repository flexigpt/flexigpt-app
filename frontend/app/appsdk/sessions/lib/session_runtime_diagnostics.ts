import { appLogger } from '@/appsdk/app/spec/appapi';
import type { DiagnosticsConfig, IDiagnostics, IDiagnosticsControls } from '@/appsdk/app/lib/diagnostics';
import { createDiagnostics } from '@/appsdk/app/lib/diagnostics';

const sessionRuntimeCounters = [
	'runtimeSessionHydrationReads',
	'runtimeSessionHydrationReadCoalesced',
	'runtimeSessionHydrations',
	'runtimeSessionResyncReads',
	'runtimeSessionResyncRequests',
	'runtimeSessionReadFailures',
	'runtimeSessionRecoveryFailures',
	'runtimeSessionInitializationsRetried',
	'runtimeSessionListenerFailures',
	'runtimeResponseStreamPublishes',
	'runtimeResponseStreamListenerFailures',
	'runtimeExecutionStateRegressions',
	'runtimeAppToolResultUpserts',
	'runtimeSessionEventsReceived',
	'runtimeSessionEventsBuffered',
	'runtimeSessionStorePublishes',
	'runtimeSessionCursorGaps',
	'runtimeSessionCursorDuplicates',
	'runtimeResponseCursorDuplicates',
	'runtimeWorkflowCursorDuplicates',
	'runtimeResponseTextDeltas',
	'runtimeResponseThinkingDeltas',
	'runtimeResponseCompleted',
	'runtimeResponseStateUpdates',
	'runtimeResponseStateRegressions',
	'runtimeResponseDeltaDuplicates',
	'runtimeResponseDeltaChunksBuffered',
	'runtimeResponseCommands',
	'runtimeExecutionUpdates',
	'runtimeConversationMessageUpserts',
	'runtimeComposerConfigurationUpdates',
	'runtimeCommandAttempts',
	'runtimeCommandCoalesced',
	'runtimeCommandReceipts',
	'runtimeCommandRejected',
	'runtimeCommandUnknownOutcomes',
	'runtimeSessionReplayRecoveries',
	'runtimeSessionReplayFallbackReads',
] as const;

const sessionRuntimeGauges = [
	'runtimeSessionStores',
	'runtimeSessionBufferedEvents',
	'runtimeSessionStreamSources',
	'runtimePendingCommands',
] as const;

type SessionRuntimeCounter = (typeof sessionRuntimeCounters)[number];
type SessionRuntimeGauge = (typeof sessionRuntimeGauges)[number];

export type SessionRuntimeDiagnostics = IDiagnostics<SessionRuntimeCounter, SessionRuntimeGauge>;

export type SessionRuntimeDiagnosticsInitializationOptions = Pick<
	DiagnosticsConfig,
	'debugEnabled' | 'frontendTraceEnabled' | 'frontendErrorEnabled' | 'backendLogEnabled'
>;

type SessionRuntimeDiagnosticsControls = IDiagnosticsControls<SessionRuntimeCounter, SessionRuntimeGauge>;

const config: DiagnosticsConfig = {
	scope: 'session_runtime',
	windowProperty: '__flexigptSessionRuntimeDebug',
	debugEnabled: false,
	maxEvents: 256,
	maxEventFieldLength: 512,
	frontendTraceEnabled: false,
	frontendErrorEnabled: true,
	backendLogEnabled: false,
	traceLabel: '### session runtime trace',
	errorLabel: '### session runtime error',
};

const instance = createDiagnostics({
	counters: sessionRuntimeCounters,
	gauges: sessionRuntimeGauges,
	config,
});

export const sessionRuntimeDiagnostics: SessionRuntimeDiagnostics = instance;

declare global {
	interface Window {
		readonly __flexigptSessionRuntimeDebug?: SessionRuntimeDiagnosticsControls;
	}
}

/**
 * Applications may call this from their diagnostics bootstrap. Runtime code
 * remains usable without explicit initialization and reports frontend errors
 * according to the default configuration.
 */
export function initializeSessionRuntimeDiagnostics(options?: SessionRuntimeDiagnosticsInitializationOptions): void {
	if (options) {
		instance.configureRuntimeOptions(options);
	}

	instance.setBackendLogger(appLogger);
}
