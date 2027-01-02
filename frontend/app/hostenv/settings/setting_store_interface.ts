import type { AppRegistration, AppTheme, DebugSettings, SettingsSchema } from '@/hostenv/settings/setting';

export interface ISettingStoreAPI {
	setAppTheme: (theme: AppTheme) => Promise<void>;
	setDebugSettings: (settings: DebugSettings) => Promise<void>;
	getSettings: (forceFetch?: boolean) => Promise<SettingsSchema>;
	registerApp(app: AppRegistration): Promise<void>;
	unregisterApp(appID: string): Promise<void>;
}
