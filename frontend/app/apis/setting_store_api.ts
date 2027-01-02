import { getSettings, registerApp, setAppTheme, setDebugSettings, unregisterApp } from '@/apis/settings/settingstore';

import type { ISettingStoreAPI } from '@/hostenv/settings/setting_store_interface';

export const settingstoreAPI: ISettingStoreAPI = {
	setAppTheme: setAppTheme,
	setDebugSettings: setDebugSettings,
	registerApp: registerApp,
	unregisterApp: unregisterApp,
	getSettings: getSettings,
};
