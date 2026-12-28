import { getSettings, setAppTheme, setDebugSettings } from '@/apis/settings/settingstore';

import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

export const settingstoreAPI: ISettingStoreAPI = {
	setAppTheme: setAppTheme,
	setDebugSettings: setDebugSettings,
	getSettings: getSettings,
};
