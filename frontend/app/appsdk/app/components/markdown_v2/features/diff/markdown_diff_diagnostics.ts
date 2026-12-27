import type { DiagnosticsConfig, IDiagnostics, IDiagnosticsControls } from '@/appsdk/app/lib/diagnostics';
import { createDiagnostics } from '@/appsdk/app/lib/diagnostics';
import { appLogger } from '@/appsdk/app/spec/appapi';

/**
 * Markdown diff-specific counters.
 *
 * Each counter is automatically initialized to zero.
 */
const markdownDiffCounters = [
	// Inventory and scope updates.
	'markdownInventoryPasses',
	'inventorySourceChanges',

	// Interactive-diff parsing and path preparation.
	'patchParses',
	'pathPrepareCalls',
	'preparedSnapshotHits',
	'messageEvidenceParses',

	// Diff scope state.
	'storePublications',

	// Diff apply controller lifecycle.
	'runtimeCreations',
	'runtimePublications',
	'runtimeConfigurations',

	// Diff backend operations.
	'backendReviews',
	'backendApplies',
] as const;

/**
 * Markdown diff-specific gauges.
 *
 * Gauges represent current state and are maintained even when
 * debug recording is disabled.
 */
const markdownDiffGauges = ['runtimeCacheEntries', 'runtimeCacheSourceBytes', 'runtimeSubscriptions'] as const;

/**
 * Markdown diff diagnostics configuration.
 */
const markdownDiffDiagnosticsConfig: DiagnosticsConfig = {
	scope: 'markdown_v2_diff',

	windowProperty: '__flexigptMarkdownV2DiffDebug',

	debugEnabled: false,

	maxEvents: 256,
	maxEventFieldLength: 512,

	frontendTraceEnabled: false,
	frontendErrorEnabled: true,

	backendLogEnabled: false,

	traceLabel: '### markdown v2 diff trace',
	errorLabel: '### markdown v2 diff error',
};

export type MarkdownDiffDiagnosticsInitializationOptions = Pick<
	DiagnosticsConfig,
	'debugEnabled' | 'frontendTraceEnabled' | 'frontendErrorEnabled' | 'backendLogEnabled'
>;

/**
 * Counter and gauge names are derived from their definitions.
 */
type MarkdownDiffCounter = (typeof markdownDiffCounters)[number];

type MarkdownDiffGauge = (typeof markdownDiffGauges)[number];

/**
 * Complete Markdown diff diagnostics interface.
 */
export type MarkdownDiffDiagnostics = IDiagnostics<MarkdownDiffCounter, MarkdownDiffGauge>;

/**
 * Browser debugging controls.
 */
type MarkdownDiffDiagnosticsControls = IDiagnosticsControls<MarkdownDiffCounter, MarkdownDiffGauge>;

/**
 * Shared Markdown diff diagnostics instance.
 *
 * Created once when this module is initialized.
 *
 * The backend logger can be injected during application startup.
 */
const markdownDiffDiagnosticsInstance = createDiagnostics({
	counters: markdownDiffCounters,
	gauges: markdownDiffGauges,
	config: markdownDiffDiagnosticsConfig,
});

export const markdownDiffDiagnostics: MarkdownDiffDiagnostics = markdownDiffDiagnosticsInstance;

/**
 * Optional browser-global typing for developer tools and tests.
 */
declare global {
	interface Window {
		readonly __flexigptMarkdownV2DiffDebug?: MarkdownDiffDiagnosticsControls;
	}
}

/**
 * Apply startup diagnostic settings and connect the backend logger.
 *
 * Call this during application startup after the application API has
 * initialized its logger.
 */
export function initializeMarkdownDiffDiagnostics(options?: MarkdownDiffDiagnosticsInitializationOptions): void {
	if (options) {
		markdownDiffDiagnosticsInstance.configureRuntimeOptions(options);
	}

	markdownDiffDiagnosticsInstance.setBackendLogger(appLogger);
}
