// appsdk/spec/host/host_app_interface.ts

import type { AppOpenURLResult, AppSetupRequest, AppSetupResult } from '@/appsdk/spec/host/host';

/**
 * Minimal host boundary needed by the current consumer paths.
 *
 * The implementation is supplied by the application shell.
 * Backend providers do not have to implement operating-system navigation.
 */
export interface IHostAppAPI {
	/** Validates the URL and applies host policy before opening it. */
	openExternalURL(url: string): Promise<AppOpenURLResult>;

	/**
	 * Opens authorized shell-owned setup UI.
	 * Consumer components do not import its management service dependencies.
	 */
	requestSetup?(request: AppSetupRequest): Promise<AppSetupResult>;
}
