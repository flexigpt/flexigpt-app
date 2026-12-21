// appsdk/app/app_lifecycle_interface.ts

import type { AppRuntimeContext, AppRuntimeServices, IAppRuntime } from '@/appsdk/app/app_runtime_interface';
import type { CommandID } from '@/appsdk/sessions/base_core';

/** Local client lifecycle, not a backend execution lifecycle. */
export enum AppRuntimeState {
	Active = 'active',
	Disposing = 'disposing',
	Disposed = 'disposed',
}

/** Safe local teardown failure information. */
export interface AppRuntimeDisposalProblem {
	readonly code: string;
	readonly message: string;
}

/**
 * Records unfinished admission knowledge when local resources are released.
 * The IDs do not imply that backend execution was cancelled or rejected.
 */
export interface AppRuntimeDisposalReport {
	readonly unsettledCommandIDs: readonly CommandID[];
	readonly problems: readonly AppRuntimeDisposalProblem[];
}

/**
 * Shell-owned lifetime.
 *
 * Disposal stops owned observations, local polling, callbacks, and view-local
 * resources. It releases memory-retained command bodies.
 *
 * It does not cancel admitted work, disconnect shared MCP servers, or dispose
 * service objects owned by another runtime.
 */
export interface IAppRuntimeLifecycle {
	getState(): AppRuntimeState;

	observeState(listener: (state: AppRuntimeState) => void): () => void;

	/** Idempotent. Repeated calls share the same disposal operation. */
	dispose(): Promise<AppRuntimeDisposalReport>;
}

/** The shell retains lifecycle; ordinary app components receive runtime. */
export interface AppRuntimeBinding {
	readonly runtime: IAppRuntime;
	readonly lifecycle: IAppRuntimeLifecycle;
}

/**
 * Inputs assembled outside the SDK's public specification.
 *
 * releaseLocalResources must release only resources owned by this binding.
 * An existing provider dispose method must be checked before it is used here.
 */
export interface AppRuntimeInitialization {
	readonly context: AppRuntimeContext;
	readonly services: AppRuntimeServices;
	readonly releaseLocalResources: () => Promise<void>;
}

/**
 * Binds already constructed services and establishes local lifetime ownership.
 * It does not construct a named backend provider or register backend resources.
 */
export interface IAppRuntimeInitializer {
	initialize(request: AppRuntimeInitialization): AppRuntimeBinding;
}
