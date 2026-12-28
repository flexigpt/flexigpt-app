import type { ReactNode } from 'react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import {
	isRouteErrorResponse,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	useLocation,
	useNavigate,
} from 'react-router';

import { GenericThemeProvider } from '@/hooks/use_theme_provider';

import type { AppTheme } from '@/components/settings/setting';
import { ErrorRecoveryScreen } from '@/components/apperror/error_recovery_screen';
import { recordFrontendCrash, reportFrontendError } from '@/components/apperror/frontend_error_reporter';
import { CustomThemeDark, CustomThemeLight, ThemeType } from '@/components/settings/setting';
import { getStartupThemeSync, initStartupTheme } from '@/components/settings/use_startup_theme';
import { Sidebar } from '@/components/sidebar';

// oxlint-disable-next-line import/no-unassigned-import
import '@/globals.css';

import { ensureWorker } from '@/appsdk/app/components/markdown_v2/features/highlight/use_highlight';

import { attachmentsDropHostAPI } from '@/apis/attachment_drop_api';

import type { Route } from './+types/root';

export function CustomThemeProvider({ children }: { children: ReactNode }) {
	const startup: AppTheme = (() => {
		try {
			return getStartupThemeSync();
		} catch {
			return { type: ThemeType.System, name: 'system' } as AppTheme;
		}
	})();

	return (
		<GenericThemeProvider
			storageKey="flexigpt-theme"
			defaultTheme={startup.name}
			lightTheme={CustomThemeLight}
			darkTheme={CustomThemeDark}
		>
			{children}
		</GenericThemeProvider>
	);
}

// oxlint-disable-next-line react/only-export-components
export const meta: Route.MetaFunction = () => [
	{ title: 'FlexiGPT' },
	{ name: 'description', content: 'The FlexiGPT ecosystem agent' },
];

export function Layout({ children }: { children: ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<Meta />
				<Links />
			</head>
			{/* The desktop host can apply a resize cursor to body before client hydration. */}
			<body suppressHydrationWarning className="m-0 h-full overflow-hidden p-0 antialiased">
				{children}
				<ScrollRestoration />
				<Scripts />
			</body>
		</html>
	);
}

function domReady() {
	if (document.readyState === 'complete' || document.readyState === 'interactive') {
		return Promise.resolve();
	}
	return new Promise<void>(resolve => {
		document.addEventListener(
			'DOMContentLoaded',
			() => {
				resolve();
			},
			{ once: true }
		);
	});
}

async function loadWailsRuntime(): Promise<void> {
	await import('@wailsio/runtime');
}

function createCrashCountStore() {
	let crashCount = 0;
	const listeners = new Set<() => void>();

	const publish = (nextCrashCount: number) => {
		if (crashCount === nextCrashCount) {
			return;
		}

		crashCount = nextCrashCount;
		for (const listener of listeners) {
			listener();
		}
	};

	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	};

	return {
		getSnapshot: () => crashCount,
		publish,
		subscribe,
	};
}

const getServerCrashCount = () => 0;

// oxlint-disable-next-line react/only-export-components
export async function clientLoader() {
	// Wait for DOM content to be loaded and Wails runtime to be injected
	await domReady();
	try {
		await loadWailsRuntime();
		attachmentsDropHostAPI.startListener();
	} catch (error) {
		reportFrontendError(error, { phase: 'root.client_loader.attachments_drop_start' });
	}

	// These are startup initializers. If one fails, log it but do not blank the app.
	// If you later decide one of these is truly mandatory, rethrow that specific failure.
	const results = await Promise.allSettled([initStartupTheme()]);
	const names = ['initStartupTheme'];

	results.forEach((result, index) => {
		if (result.status === 'rejected') {
			reportFrontendError(result.reason, { phase: 'root.client_loader', task: names[index] });
		}
	});
}

// Important! Force the client loader to run during hydration and not just during ssr build.
clientLoader.hydrate = true as const;

// oxlint-disable-next-line no-restricted-exports
export default function Root() {
	const navigate = useNavigate();
	const location = useLocation();
	const pathnameRef = useRef(location.pathname);

	// Init worker on mount.
	useEffect(() => {
		let cancelled = false;
		let cancelScheduled: (() => void) | undefined;

		const startWorker = () => {
			if (cancelled) {
				return;
			}

			try {
				void Promise.resolve(ensureWorker()).catch((error: unknown) => {
					reportFrontendError(error, { phase: 'highlight_worker.ensure_async' });
				});
			} catch (error) {
				reportFrontendError(error, { phase: 'highlight_worker.ensure_sync' });
			}
		};

		let requestCallAvailable = false;
		if ('requestIdleCallback' in window) {
			requestCallAvailable = true;
		}
		if (requestCallAvailable) {
			const idleID = window.requestIdleCallback(startWorker);
			cancelScheduled = () => {
				window.cancelIdleCallback(idleID);
			};
		} else {
			const timerID = window.setTimeout(startWorker, 300);
			cancelScheduled = () => {
				window.clearTimeout(timerID);
			};
		}

		return () => {
			cancelled = true;
			cancelScheduled?.();
		};
	}, []);

	useEffect(() => {
		pathnameRef.current = location.pathname;
	}, [location.pathname]);

	// If a drop occurs and no chat drop-target is registered yet (e.g. user is on Tools/Settings),
	// navigate to /chats. The controller will keep the payload queued and flush it once the
	// chat input registers as drop target.
	useEffect(() => {
		attachmentsDropHostAPI.setNoTargetHandler(() => {
			try {
				const p = pathnameRef.current || '';
				if (p.startsWith('/chats')) {
					return;
				}
				void navigate('/chats', { replace: false });
			} catch (error) {
				reportFrontendError(error, { phase: 'attachments_drop.no_target_handler' });
			}
		});

		return () => {
			attachmentsDropHostAPI.setNoTargetHandler(null);
		};
	}, [navigate]);

	return (
		<CustomThemeProvider>
			<Sidebar>
				<Outlet />
			</Sidebar>
		</CustomThemeProvider>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	const navigate = useNavigate();
	const [crashCountStore] = useState(() => createCrashCountStore());
	const crashCount = useSyncExternalStore(crashCountStore.subscribe, crashCountStore.getSnapshot, getServerCrashCount);

	useEffect(() => {
		const isNotFound = isRouteErrorResponse(error) && error.status === 404;
		if (isNotFound) {
			return;
		}

		crashCountStore.publish(recordFrontendCrash('react_router.root_error_boundary'));
		reportFrontendError(error, {
			phase: 'react_router.root_error_boundary',
		});
	}, [crashCountStore, error]);

	let title = 'Something went wrong';
	let message = 'This page hit an unexpected error.';
	let technicalDetails: string | undefined;

	if (isRouteErrorResponse(error)) {
		title = error.status === 404 ? '404' : 'Error';
		message =
			error.status === 404
				? 'The requested page could not be found.'
				: error.statusText || `The page failed with status ${error.status}.`;

		if (error.status !== 404) {
			technicalDetails = `${error.status} ${error.statusText}`;
		}
	} else if (error instanceof Error) {
		message = error.message || message;
		technicalDetails = error.stack || error.message;
	} else if (error) {
		message = JSON.stringify(error, null, 2);
		technicalDetails = message;
	}

	return (
		<ErrorRecoveryScreen
			title={title}
			message={message}
			technicalDetails={technicalDetails}
			showResetLocalState={crashCount >= 2}
			onGoHome={() => {
				void navigate('/', { replace: true });
			}}
		/>
	);
}

export function HydrateFallback() {
	return (
		<div id="loading-splash" className="flex h-screen w-full flex-col items-center justify-center gap-4">
			<div id="loading-splash-spinner" />
			<span className="loading loading-dots loading-xl text-primary-content" />
		</div>
	);
}
