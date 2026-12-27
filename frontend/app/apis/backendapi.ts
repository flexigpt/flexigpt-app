import type { AttachmentsDroppedPayload } from '@/appsdk/spec/contexts/attachment';

import * as backendBridge from '@/apis/backend/backend';
import * as attachmentsDropBridge from '@/apis/contexts/attachmentsdrop';
import * as settingStoreBridge from '@/apis/settings/settingstore';

import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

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

/**
 * Provides host-shell attachment-drop listener lifecycle operations.
 */
export interface IAttachmentsDropHostAPI {
	startListener(): () => void;

	setNoTargetHandler(listener: ((payload: AttachmentsDroppedPayload) => void) | null): void;
}

export const attachmentsDropHostAPI: IAttachmentsDropHostAPI = {
	startListener: attachmentsDropBridge.startListener,
	setNoTargetHandler: attachmentsDropBridge.setNoTargetHandler,
};

export const settingstoreAPI: ISettingStoreAPI = {
	setAppTheme: settingStoreBridge.setAppTheme,
	setDebugSettings: settingStoreBridge.setDebugSettings,
	getSettings: settingStoreBridge.getSettings,
};
