import { Application, Window } from '@wailsio/runtime';

import { GetAppVersion, Ping } from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/backendapi';

export function appQuit(): void {
	void Application.Quit();
}

export function appWindowMinimise(): void {
	void Window.Minimise();
}

export function appWindowToggleMaximise(): void {
	void Window.ToggleMaximise();
}

export async function isAppWindowMaximised(): Promise<boolean> {
	return await Window.IsMaximised();
}

export async function getAppVersion(): Promise<string> {
	return await GetAppVersion();
}

export async function ping(): Promise<string> {
	return await Ping();
}
