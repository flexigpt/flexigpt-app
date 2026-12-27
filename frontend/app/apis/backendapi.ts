import * as backendBridge from '@/apis/backend/backend';

export interface IBackendAPI {
	appQuit: () => void;
	appWindowMinimise: () => void;
	appWindowToggleMaximise: () => void;
	isAppWindowMaximised: () => Promise<boolean>;

	getAppVersion: () => Promise<string>;
	ping: () => Promise<string>;
}

export const backendAPI: IBackendAPI = {
	appQuit: backendBridge.appQuit,
	appWindowMinimise: backendBridge.appWindowMinimise,
	appWindowToggleMaximise: backendBridge.appWindowToggleMaximise,
	isAppWindowMaximised: backendBridge.isAppWindowMaximised,
	getAppVersion: backendBridge.getAppVersion,
	ping: backendBridge.ping,
};
