// appsdk/sessions/session_view_app_interface.ts

import type { SessionID, TurnID } from '@/appsdk/sessions/base_core';
import type {
	AppExecutionView,
	AppResponseView,
	AppSessionViewRead,
	AppViewObservation,
} from '@/appsdk/sessions/session_view';
import type { WorkflowExecutionID } from '@/appsdk/sessions/workflow';

/**
 * Controls a view read.
 *
 * signal cancels local waiting even if the transport cannot cancel the read.
 * refresh uses the existing provider refresh path, not a new consistency barrier.
 */
export interface AppViewReadOptions {
	readonly signal?: AbortSignal;
	readonly refresh?: boolean;
}

/**
 * Consumer projections over existing Session reads and observations.
 *
 * Views for one Session share observation and projection work.
 * Historical messages do not trigger separate catalog hydration requests.
 *
 * Observation supplies complete views, suppresses stale responses, and preserves
 * the last readable value across temporary failures.
 *
 * Callbacks do not run synchronously before subscribe returns.
 * Unsubscription stops callbacks but never cancels admitted work.
 */
export interface ISessionViewAppAPI {
	readSession(sessionID: SessionID, options?: AppViewReadOptions): Promise<AppSessionViewRead>;

	observeSession(sessionID: SessionID, listener: (value: AppViewObservation<AppSessionViewRead>) => void): () => void;

	readExecution(
		sessionID: SessionID,
		executionID: WorkflowExecutionID,
		options?: AppViewReadOptions
	): Promise<AppExecutionView>;

	observeExecution(
		sessionID: SessionID,
		executionID: WorkflowExecutionID,
		listener: (value: AppViewObservation<AppExecutionView>) => void
	): () => void;

	readResponse(sessionID: SessionID, turnID: TurnID, options?: AppViewReadOptions): Promise<AppResponseView>;

	observeResponse(
		sessionID: SessionID,
		turnID: TurnID,
		listener: (value: AppViewObservation<AppResponseView>) => void
	): () => void;
}
