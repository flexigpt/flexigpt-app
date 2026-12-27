import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

import { getSettings, setAppTheme, setDebugSettings } from '@/apis/settings/settingstore';

export const settingstoreAPI: ISettingStoreAPI = {
	setAppTheme: setAppTheme,
	setDebugSettings: setDebugSettings,
	getSettings: getSettings,
};
