import type { AppOpenURLResult } from '@/appsdk/spec/host/host';
import type { IHostAppAPI } from '@/appsdk/spec/host/host_app_interface';
import { AppOpenURLState } from '@/appsdk/spec/host/host';

import { openURL as backendOpenURL } from '@/apis/backend/backend';

function errorMessage(error: unknown): string {
	return error instanceof Error && error.message.trim() ? error.message : String(error);
}

export class HostAppAPI implements IHostAppAPI {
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
}
