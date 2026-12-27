import type { AppOpenURLResult, AppSetupRequest, AppSetupResult } from '@/appsdk/spec/host/host';
import type { IHostAppAPI } from '@/appsdk/spec/host/host_app_interface';
import { AppOpenURLState, AppSetupState } from '@/appsdk/spec/host/host';

import { openURL as backendOpenURL } from '@/apis/backend/backend';

export type ShellSetupHandler = (request: AppSetupRequest) => Promise<AppSetupResult>;

function errorMessage(error: unknown): string {
	return error instanceof Error && error.message.trim() ? error.message : String(error);
}

export class HostAppAPI implements IHostAppAPI {
	constructor(private readonly setupHandler?: ShellSetupHandler) {}

	async openExternalURL(url: string): Promise<AppOpenURLResult> {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			return {
				state: AppOpenURLState.Denied,
				message: 'The URL is invalid.',
			};
		}

		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return {
				state: AppOpenURLState.Denied,
				message: 'Only HTTP and HTTPS links can be opened.',
			};
		}

		try {
			backendOpenURL(parsed.toString());
			return { state: AppOpenURLState.Opened };
		} catch (error) {
			return {
				state: AppOpenURLState.Denied,
				message: errorMessage(error),
			};
		}
	}

	async requestSetup(request: AppSetupRequest): Promise<AppSetupResult> {
		if (!this.setupHandler) {
			return {
				state: AppSetupState.Unavailable,
				message: 'Shell-owned setup UI is not available in this host.',
			};
		}

		return this.setupHandler(request);
	}
}
