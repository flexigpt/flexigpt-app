import { appLogger } from '@/appsdk/app/spec/appapi';
import type { DiagnosticsConfig, IDiagnostics, IDiagnosticsControls } from '@/appsdk/app/lib/diagnostics';
import { createDiagnostics } from '@/appsdk/app/lib/diagnostics';

/**
 * API-layer counters.
 *
 * This instance owns instrumentation emitted by files under `app/apis`.
 */
const apiCounters = [
	// Session runtime event validation and listener delivery.
	'runtimeSessionInvalidEvents',
	'runtimeSessionListenerFailures',

	// API bridge lifecycle.
	'runtimeSessionBridgeAttaches',
	'runtimeSessionBridgeDetaches',
	'runtimeSessionBridgeReattachments',

	// Session management observers.
	'runtimeSessionEventsForwarded',
	'runtimeSessionResyncRequired',
] as const;

/**
 * API-layer gauges.
 */
const apiGauges = ['runtimeSessionObservers'] as const;

/**
 * API diagnostics configuration.
 */
const apiDiagnosticsConfig: DiagnosticsConfig = {
	scope: 'api',

	windowProperty: '__flexigptApiDebug',

	debugEnabled: false,

	maxEvents: 256,
	maxEventFieldLength: 512,

	frontendTraceEnabled: false,
	frontendErrorEnabled: true,

	backendLogEnabled: false,

	traceLabel: '### api trace',
	errorLabel: '### api error',
};

type ApiDiagnosticsInitializationOptions = Pick<
	DiagnosticsConfig,
	'debugEnabled' | 'frontendTraceEnabled' | 'frontendErrorEnabled' | 'backendLogEnabled'
>;

/**
 * Counter and gauge names are derived from their definitions.
 */
type ApiCounter = (typeof apiCounters)[number];

type ApiGauge = (typeof apiGauges)[number];

/**
 * Complete API diagnostics interface.
 */
export type ApiDiagnostics = IDiagnostics<ApiCounter, ApiGauge>;

/**
 * Browser debugging controls.
 */
type ApiDiagnosticsControls = IDiagnosticsControls<ApiCounter, ApiGauge>;

/**
 * Shared API diagnostics instance.
 *
 * Created once when this module is initialized.
 *
 * The backend logger is connected during application startup.
 */
const apiDiagnosticsInstance = createDiagnostics({
	counters: apiCounters,
	gauges: apiGauges,
	config: apiDiagnosticsConfig,
});

export const apiDiagnostics: ApiDiagnostics = apiDiagnosticsInstance;

/**
 * Optional browser-global typing for developer tools and tests.
 */
declare global {
	interface Window {
		readonly __flexigptApiDebug?: ApiDiagnosticsControls;
	}
}

/**
 * Apply startup diagnostic settings and connect the backend logger.
 *
 * Call this during application startup after the application API has
 * initialized its logger.
 */
export function initializeApiDiagnostics(options: ApiDiagnosticsInitializationOptions): void {
	apiDiagnosticsInstance.configureRuntimeOptions(options);
	apiDiagnosticsInstance.setBackendLogger(appLogger);
}
