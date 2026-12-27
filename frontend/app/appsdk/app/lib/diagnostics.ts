type TraceFields = Record<string, unknown>;

type DebugFieldValue = string | number | boolean | null;

type DebugFields = Record<string, DebugFieldValue>;

interface DebugEvent {
	event: string;
	at: string;
	fields: DebugFields;
}

/**
 * Minimum logging interface required by diagnostics.
 *
 * An application logger can be injected directly if it implements
 * these methods.
 */
interface IDiagnosticsLogger {
	debug(message: string, fields: TraceFields): void;
	error(message: string, fields: TraceFields): void;
}

/**
 * Snapshot of the current diagnostics state.
 *
 * All returned collections are independent copies of the internal state.
 */
interface DiagnosticsSnapshot<TCounter extends string, TGauge extends string> {
	enabled: boolean;
	counters: Record<TCounter, number>;
	gauges: Record<TGauge, number>;
	eventCounts: Record<string, number>;
	events: DebugEvent[];
}

/**
 * Public debugging controls.
 *
 * Only this interface is exposed through the configured window property.
 */
export interface IDiagnosticsControls<TCounter extends string, TGauge extends string> {
	enable(): void;

	disable(): void;

	reset(): void;

	snapshot(): DiagnosticsSnapshot<TCounter, TGauge>;
}

/**
 * Instrumentation interface used by application code.
 *
 * Callers that only produce diagnostics can depend on this interface
 * without receiving configuration or debugging controls.
 */
interface IDiagnosticsWriter<TCounter extends string, TGauge extends string> {
	count(name: TCounter): void;

	setGauge(name: TGauge, value: number): void;

	changeGauge(name: TGauge, delta: number): void;

	recordEvent(event: string, fields?: TraceFields): void;

	trace(event: string, fields?: TraceFields): void;

	reportError(event: string, error: unknown, fields?: TraceFields): void;
}

/**
 * Complete diagnostics interface.
 */
export interface IDiagnostics<TCounter extends string, TGauge extends string>
	extends IDiagnosticsControls<TCounter, TGauge>, IDiagnosticsWriter<TCounter, TGauge> {
	setBackendLogger(logger: IDiagnosticsLogger | undefined): void;
}

/**
 * Caller-specific diagnostics configuration.
 */
export interface DiagnosticsConfig {
	/**
	 * Scope included in trace and error payloads.
	 */
	scope: string;

	/**
	 * Optional property used to expose debugging controls on window.
	 *
	 * Omit this property to disable browser-global exposure.
	 */
	windowProperty?: string;

	/**
	 * Initial counter and debug-event recording state.
	 */
	debugEnabled: boolean;

	/**
	 * Maximum number of recent debug events to retain.
	 */
	maxEvents: number;

	/**
	 * Maximum length of a string field stored in a debug event.
	 */
	maxEventFieldLength: number;

	/**
	 * Write verbose trace messages to the browser console.
	 */
	frontendTraceEnabled: boolean;

	/**
	 * Write errors to the browser console independently of tracing.
	 */
	frontendErrorEnabled: boolean;

	/**
	 * Forward trace messages and errors to the backend logger.
	 */
	backendLogEnabled: boolean;

	/**
	 * Label used for trace messages.
	 */
	traceLabel: string;

	/**
	 * Label used for error messages.
	 */
	errorLabel: string;
}

/**
 * Options required to create an independent diagnostics instance.
 */
export interface DiagnosticsOptions<TCounter extends string, TGauge extends string> {
	counters: readonly TCounter[];

	gauges: readonly TGauge[];

	config: DiagnosticsConfig;

	/**
	 * Optional initial backend logger.
	 *
	 * A logger can also be injected later using setBackendLogger().
	 */
	backendLogger?: IDiagnosticsLogger;
}

type DiagnosticsRuntimeOptions = Pick<
	DiagnosticsConfig,
	'debugEnabled' | 'frontendTraceEnabled' | 'frontendErrorEnabled' | 'backendLogEnabled'
>;

type ConfigurableDiagnostics<TCounter extends string, TGauge extends string> = IDiagnostics<TCounter, TGauge> & {
	configureRuntimeOptions(options: DiagnosticsRuntimeOptions): void;
};

/**
 * Create a zero-initialized metric collection.
 */
function createMetrics<TName extends string>(names: readonly TName[]): Record<TName, number> {
	return Object.fromEntries(names.map(name => [name, 0])) as Record<TName, number>;
}

/**
 * Extract bounded primitive diagnostic metadata.
 *
 * Nested objects, arrays, functions, and other unsupported values
 * are not stored in the debug event history.
 */
function sanitizeDebugFields(fields: TraceFields, maxFieldLength: number): DebugFields {
	const safe = Object.create(null) as DebugFields;

	for (const [key, value] of Object.entries(fields)) {
		if (typeof value === 'string') {
			safe[key] = value.slice(0, maxFieldLength);
		} else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
			safe[key] = value;
		}
	}

	return safe;
}

function traceErrorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}

	if (typeof error === 'string') {
		return error;
	}

	try {
		return JSON.stringify(error) ?? 'Unknown error';
	} catch {
		return 'Unknown error';
	}
}

function tracePayload(scope: string, event: string, fields: TraceFields): TraceFields {
	return {
		...fields,
		scope,
		event,
		at: new Date().toISOString(),
	};
}

/**
 * Create an independent diagnostics instance.
 *
 * No state is shared between instances.
 *
 * Counter and gauge names are inferred from the supplied definitions.
 */
export function createDiagnostics<TCounter extends string, TGauge extends string>(
	options: DiagnosticsOptions<TCounter, TGauge>
): ConfigurableDiagnostics<TCounter, TGauge> {
	const config = { ...options.config };

	if (!Number.isSafeInteger(config.maxEvents) || config.maxEvents < 0) {
		throw new RangeError('Diagnostics maxEvents must be a non-negative integer.');
	}

	if (!Number.isSafeInteger(config.maxEventFieldLength) || config.maxEventFieldLength < 0) {
		throw new RangeError('Diagnostics maxEventFieldLength must be a non-negative integer.');
	}

	const counters = createMetrics(options.counters);
	const gauges = createMetrics(options.gauges);

	const events: DebugEvent[] = [];
	const eventCounts = new Map<string, number>();

	let backendLogger = options.backendLogger;

	function setBackendLogger(logger: IDiagnosticsLogger | undefined): void {
		backendLogger = logger;
	}

	function configureRuntimeOptions(opt: DiagnosticsRuntimeOptions): void {
		config.debugEnabled = opt.debugEnabled;
		config.frontendTraceEnabled = opt.frontendTraceEnabled;
		config.frontendErrorEnabled = opt.frontendErrorEnabled;
		config.backendLogEnabled = opt.backendLogEnabled;
	}

	function count(name: TCounter): void {
		if (config.debugEnabled) {
			counters[name] += 1;
		}
	}

	/**
	 * Gauges represent current application state.
	 *
	 * Update them even when debug recording is disabled.
	 */
	function setGauge(name: TGauge, value: number): void {
		gauges[name] = value;
	}

	function changeGauge(name: TGauge, delta: number): void {
		gauges[name] += delta;
	}

	/**
	 * Record bounded diagnostic metadata.
	 *
	 * Callers must not pass message bodies, prompts, attachment content,
	 * credentials, or complete configurations.
	 */
	function recordEvent(event: string, fields: TraceFields = {}): void {
		if (!config.debugEnabled) {
			return;
		}

		eventCounts.set(event, (eventCounts.get(event) ?? 0) + 1);

		if (config.maxEvents === 0) {
			return;
		}

		events.push({
			event,
			at: new Date().toISOString(),
			fields: sanitizeDebugFields(fields, config.maxEventFieldLength),
		});

		if (events.length > config.maxEvents) {
			events.splice(0, events.length - config.maxEvents);
		}
	}

	/**
	 * Record an event and optionally forward its trace payload to
	 * the browser console and backend logger.
	 *
	 * Debug recording is independent of trace logging.
	 */
	function trace(event: string, fields: TraceFields = {}): void {
		recordEvent(event, fields);

		if (!config.frontendTraceEnabled && !config.backendLogEnabled) {
			return;
		}

		const payload = tracePayload(config.scope, event, fields);

		if (config.frontendTraceEnabled) {
			console.log(config.traceLabel, payload);
		}

		if (config.backendLogEnabled) {
			backendLogger?.debug(config.traceLabel, payload);
		}
	}

	/**
	 * Report an error independently of verbose trace logging.
	 *
	 * Preserve the original error as a console argument so browser
	 * developer tools retain the stack and inspectable error details.
	 */
	function reportError(event: string, error: unknown, fields: TraceFields = {}): void {
		recordEvent(event, {
			...fields,
			errorType: error instanceof Error ? error.name : typeof error,
		});

		if (!config.frontendErrorEnabled && !config.backendLogEnabled) {
			return;
		}

		const payload = tracePayload(config.scope, event, {
			...fields,
			error: traceErrorMessage(error),
		});

		if (config.frontendErrorEnabled) {
			console.error(config.errorLabel, payload, error, error instanceof Error ? error.stack : '');
		}

		if (config.backendLogEnabled) {
			backendLogger?.error(config.errorLabel, payload);
		}
	}

	/**
	 * Reset accumulated diagnostics.
	 *
	 * Gauges are intentionally preserved because they represent
	 * current application state rather than accumulated activity.
	 */
	function reset(): void {
		for (const name of Object.keys(counters) as TCounter[]) {
			counters[name] = 0;
		}

		events.length = 0;
		eventCounts.clear();
	}

	function enable(): void {
		config.debugEnabled = true;
		reset();
	}

	function disable(): void {
		config.debugEnabled = false;
	}

	function snapshot(): DiagnosticsSnapshot<TCounter, TGauge> {
		return {
			enabled: config.debugEnabled,
			counters: { ...counters },
			gauges: { ...gauges },
			eventCounts: Object.fromEntries(eventCounts),
			events: events.map(event => ({
				...event,
				fields: { ...event.fields },
			})),
		};
	}

	const controls: IDiagnosticsControls<TCounter, TGauge> = Object.freeze({
		enable,
		disable,
		reset,
		snapshot,
	});

	/**
	 * Expose only debugging controls.
	 *
	 * Application instrumentation and backend logger injection
	 * remain inaccessible through this window property.
	 */
	if (typeof window !== 'undefined' && config.windowProperty) {
		Object.defineProperty(window, config.windowProperty, {
			configurable: true,
			enumerable: false,
			writable: false,
			value: controls,
		});
	}

	const diagnostics: ConfigurableDiagnostics<TCounter, TGauge> = {
		...controls,
		configureRuntimeOptions,
		count,
		setGauge,
		changeGauge,
		recordEvent,
		trace,
		reportError,
		setBackendLogger,
	};

	return Object.freeze(diagnostics);
}
