import { useEffect, useState } from 'react';
import { LuArrowRight, LuCircleAlert, LuSettings } from 'react-icons/lu';

import { Popover, PopoverDisclosure, PopoverHeading, usePopoverStore } from '@ariakit/react';
import { NavLink } from 'react-router';

import { throwIfAborted } from '@/appsdk/app/lib/async_utils';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';

import { backendAPI } from '@/apis/backendapi';
import { settingstoreAPI } from '@/apis/setting_store_api';

import type { SettingsSchema } from '@/hostenv/settings/setting';
import { DebugSettingsSection } from '@/hostenv/settings/debug';
import { ThemeSelector } from '@/hostenv/settings/theme';

async function loadSettings(signal: AbortSignal): Promise<SettingsSchema> {
	const settings = await settingstoreAPI.getSettings();
	throwIfAborted(signal);
	return settings;
}

function formatAppVersion(version: string): string {
	const trimmedVersion = version.trim();
	if (!trimmedVersion) {
		return '';
	}

	return trimmedVersion.startsWith('v') ? trimmedVersion : `v${trimmedVersion}`;
}

export function SettingsMenu() {
	const popover = usePopoverStore({ placement: 'bottom-end' });

	const [version, setVersion] = useState('');

	useEffect(() => {
		let cancelled = false;

		void (async () => {
			try {
				const nextVersion = await backendAPI.getAppVersion();
				if (!cancelled) {
					setVersion(nextVersion ?? '');
				}
			} catch {
				// Version metadata is optional in the settings footer.
			}
		})();

		return () => {
			cancelled = true;
		};
	}, []);

	const displayVersion = formatAppVersion(version);

	const {
		data: settings,
		error: settingsLoadError,
		isLoading,
		isRefreshing,
		reloadOrThrow,
		setData: setSettings,
	} = useAsyncResource(loadSettings, {
		initialData: null as SettingsSchema | null,
	});

	const settingsBusy = isLoading || isRefreshing;

	return (
		<>
			<PopoverDisclosure
				store={popover}
				type="button"
				className="app-no-drag btn btn-ghost btn-xs btn-circle aria-expanded:bg-base-300 mr-1 shrink-0 p-0 opacity-80 hover:opacity-100 aria-expanded:opacity-100"
				aria-label="Settings"
				title="Settings"
			>
				<LuSettings size={14} aria-hidden="true" />
			</PopoverDisclosure>

			<Popover
				store={popover}
				portal
				modal={false}
				gutter={6}
				unmountOnHide={false}
				className="app-no-drag app-scrollbar-thin bg-base-100 text-base-content border-base-300 z-50 max-h-[calc(100dvh-3rem)] w-96 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border p-4 text-sm shadow-xl outline-none"
			>
				<div className="mb-3 flex items-center justify-between gap-3">
					<PopoverHeading className="text-sm font-semibold">Settings</PopoverHeading>
				</div>

				<ThemeSelector />

				<div className="border-base-300 mt-3 border-t pt-3">
					{settingsLoadError ? (
						<div className="space-y-2">
							<div className="alert alert-error rounded-lg px-3 py-2 text-xs" role="alert">
								<LuCircleAlert className="shrink-0" size={14} aria-hidden="true" />
								<span className="wrap-break-word">
									{getErrorMessage(settingsLoadError, 'Could not load settings.')}
								</span>
							</div>

							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								disabled={settingsBusy}
								onClick={() => {
									void reloadOrThrow().catch(() => undefined);
								}}
							>
								{settingsBusy ? 'Loading...' : 'Retry'}
							</button>
						</div>
					) : settings ? (
						<DebugSettingsSection
							value={settings.debug}
							onChanged={debug => {
								setSettings(previous => (previous ? { ...previous, debug } : previous));
							}}
						/>
					) : (
						<output className="text-base-content/60 flex items-center gap-2 text-xs">
							<span className="loading loading-dots loading-sm" aria-hidden="true" />
							<span>Loading settings...</span>
						</output>
					)}
					<div className="border-base-300 mt-4 border-t pt-3">
						<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
							<img src="/icon.png" alt="" className="size-5 shrink-0" />
							<span className="text-sm font-medium">FlexiGPT</span>
							{displayVersion ? <span className="text-base-content/60 text-xs">{displayVersion}</span> : null}
							<NavLink
								to="/docs/"
								className="hover:bg-base-200 ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm"
								onClick={() => {
									popover.hide();
								}}
								title="Open documentation"
							>
								<span>Documentation</span>
								<LuArrowRight size={14} aria-hidden="true" className="shrink-0" />
							</NavLink>
						</div>
					</div>
				</div>
			</Popover>
		</>
	);
}
