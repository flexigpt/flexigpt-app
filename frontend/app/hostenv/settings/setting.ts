export const CustomThemeSystem = 'system';
export const CustomThemeLight = 'applight';
export const CustomThemeDark = 'vscode';

const DAISYUI_LIGHT_THEMES = [
	'acid',
	'autumn',
	'bumblebee',
	'caramellatte',
	'cmyk',
	'corporate',
	'cupcake',
	'cyberpunk',
	'emerald',
	'fantasy',
	'garden',
	'lemonade',
	'light',
	'lofi',
	'nord',
	'pastel',
	'retro',
	'silk',
	'valentine',
	'winter',
	'wireframe',
];

const DAISYUI_DARK_THEMES = [
	'abyss',
	'aqua',
	'black',
	'business',
	'coffee',
	'dark',
	'dim',
	'dracula',
	'forest',
	'halloween',
	'luxury',
	'monokai',
	'night',
	'sunset',
	'synthwave',
	'vscode',
];

export const ALL_DARK_THEMES = [CustomThemeDark, ...DAISYUI_DARK_THEMES];

export const DAISYUI_BUILTIN_THEMES = [...DAISYUI_LIGHT_THEMES, ...DAISYUI_DARK_THEMES] as const;

export enum ThemeType {
	System = 'system',
	Light = 'light',
	Dark = 'dark',
	Other = 'other',
}
export interface AppTheme {
	type: ThemeType;
	name: string;
}

export enum DebugLogLevel {
	Debug = 'debug',
	Info = 'info',
	Warn = 'warn',
	Error = 'error',
}

export interface DebugSettings {
	logLLMReqResp: boolean;
	disableContentStripping: boolean;
	logLevel: DebugLogLevel;
}

/**
 * One application registration persisted in Settings.
 *
 * appID is a backend-validated storage identifier. The display name is shown
 * to frontend consumers and may be changed by a later registration.
 */
export interface AppRegistration {
	appID: string;
	name: string;
}

export const DEFAULT_DEBUG_SETTINGS: DebugSettings = {
	logLLMReqResp: false,
	disableContentStripping: false,
	logLevel: DebugLogLevel.Info,
};

export interface SettingsSchema {
	appTheme: AppTheme;
	debug: DebugSettings;
	/**
	 * Registered application display names keyed by application ID.
	 */
	apps: Record<string, string>;
}
