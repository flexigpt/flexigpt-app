import type {
	AppTheme as WailsAppTheme,
	DebugSettings as WailsDebugSettings,
	GetSettingsRequest as WailsGetSettingsRequest,
	SetAppThemeRequest as WailsSetAppThemeRequest,
	SetAppThemeRequestBody as WailsSetAppThemeRequestBody,
	SetDebugSettingsRequest as WailsSetDebugSettingsRequest,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/internal/setting/models';
import { enumFromWails, enumToWails, fromWails } from '@/apis/apiutils/transport';
import {
	GetSettings,
	SetAppTheme,
	SetDebugSettings,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/settingstorewrapper';

import type { AppTheme, DebugSettings, SettingsSchema } from '@/components/settings/setting';
import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';
import { DebugLogLevel, ThemeType } from '@/components/settings/setting';

interface WailsSettingsResponse {
	Body: {
		appTheme: WailsAppTheme;
		debug: WailsDebugSettings;
	};
}

export class WailsSettingStoreAPI implements ISettingStoreAPI {
	async setAppTheme(theme: AppTheme): Promise<void> {
		const request: WailsSetAppThemeRequest = {
			Body: {
				type: enumToWails<ThemeType, WailsSetAppThemeRequestBody['type']>(
					theme.type,
					ThemeType,
					'SetAppTheme.Body.type'
				),
				name: theme.name,
			},
		};

		await SetAppTheme(request);
	}

	async setDebugSettings(settings: DebugSettings): Promise<void> {
		const request: WailsSetDebugSettingsRequest = {
			Body: {
				logLLMReqResp: settings.logLLMReqResp,
				disableContentStripping: settings.disableContentStripping,
				logLevel: enumToWails<DebugLogLevel, WailsDebugSettings['logLevel']>(
					settings.logLevel,
					DebugLogLevel,
					'SetDebugSettings.Body.logLevel'
				),
			},
		};

		await SetDebugSettings(request);
	}

	async getSettings(forceFetch?: boolean): Promise<SettingsSchema> {
		const request: WailsGetSettingsRequest = {
			ForceFetch: Boolean(forceFetch),
		};
		const body = fromWails<WailsSettingsResponse>(await GetSettings(request)).Body;

		enumFromWails(body.appTheme.type, ThemeType, 'GetSettings.Body.appTheme.type');
		enumFromWails(body.debug.logLevel, DebugLogLevel, 'GetSettings.Body.debug.logLevel');

		return fromWails<SettingsSchema>(body);
	}
}
