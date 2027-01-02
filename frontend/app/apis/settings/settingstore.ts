import type {
	DebugSettings as WailsDebugSettings,
	GetSettingsRequest as WailsGetSettingsRequest,
	RegisterAppRequest as WailsRegisterAppRequest,
	SetAppThemeRequest as WailsSetAppThemeRequest,
	SetAppThemeRequestBody as WailsSetAppThemeRequestBody,
	SetDebugSettingsRequest as WailsSetDebugSettingsRequest,
	UnregisterAppRequest as WailsUnregisterAppRequest,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/internal/setting/models';
import { enumFromWails, enumToWails, fromWails } from '@/apis/apiutils/transport';
import {
	GetSettings,
	RegisterApp,
	SetAppTheme,
	SetDebugSettings,
	UnregisterApp,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/settingstorewrapper';

import type { AppRegistration, AppTheme, DebugSettings, SettingsSchema } from '@/hostenv/settings/setting';
import { DebugLogLevel, ThemeType } from '@/hostenv/settings/setting';

export async function setAppTheme(theme: AppTheme): Promise<void> {
	const request: WailsSetAppThemeRequest = {
		Body: {
			type: enumToWails<ThemeType, WailsSetAppThemeRequestBody['type']>(theme.type, ThemeType, 'SetAppTheme.Body.type'),
			name: theme.name,
		},
	};

	await SetAppTheme(request);
}

export async function setDebugSettings(settings: DebugSettings): Promise<void> {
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

/**
 * Registers an application in the persistent Settings application registry.
 *
 * The backend owns identifier validation and preserves application data when
 * a registration is later removed.
 */
export async function registerApp(app: AppRegistration): Promise<void> {
	const request: WailsRegisterAppRequest = {
		Body: {
			appId: app.appID,
			name: app.name,
		},
	};

	await RegisterApp(request);
}

/**
 * Removes an application from the Settings application registry.
 *
 * This does not delete userdata schemas or documents.
 */
export async function unregisterApp(appID: string): Promise<void> {
	const request: WailsUnregisterAppRequest = {
		appId: appID,
	};

	await UnregisterApp(request);
}

export async function getSettings(forceFetch?: boolean): Promise<SettingsSchema> {
	const request: WailsGetSettingsRequest = {
		ForceFetch: Boolean(forceFetch),
	};
	const response = await GetSettings(request);
	if (response === null || response.Body === null) {
		throw new Error('GetSettings returned an empty response body.');
	}
	const body = response.Body;

	enumFromWails(body.appTheme.type, ThemeType, 'GetSettings.Body.appTheme.type');
	enumFromWails(body.debug.logLevel, DebugLogLevel, 'GetSettings.Body.debug.logLevel');

	return fromWails<SettingsSchema>(body);
}
