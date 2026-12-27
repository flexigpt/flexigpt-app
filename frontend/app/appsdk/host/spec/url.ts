/** Outcome of requesting external navigation. */
export enum AppOpenURLState {
	Opened = 'opened',
	Denied = 'denied',
	Cancelled = 'cancelled',
}

/** Opened means accepted by the host, not that a remote page finished loading. */
export interface AppOpenURLResult {
	readonly state: AppOpenURLState;
	readonly message?: string;
}
