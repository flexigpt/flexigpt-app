// oxlint-disable import/no-unassigned-import
import { StrictMode } from 'react';

import ReactDOM from 'react-dom/client';
import { HydratedRouter } from 'react-router/dom';

import { renderFatalStartupScreen, reportFrontendError } from '@/components/apperror/frontend_error_reporter';

import '@/apis/attachment_drop_api';
import '@/apis/backendapi';
import '@/apis/baseapi';
import '@/apis/setting_store_api';

import { AppFatalBoundary } from '@/components/apperror/error_app_fatal_boundary';

import { initializeMarkdownDiffDiagnostics } from '@/appsdk/app/components/markdown_v2/features/diff/markdown_diff_diagnostics';

import { initializeApiDiagnostics } from '@/apis/api_diagnostics';

import { initializeChatDiagnostics } from '@/chats/lib/chat_diagnostics';

import '@/globals.css';

/**
 * The single client-side diagnostics switchboard.
 *
 * These settings apply to API, chat, and Markdown diff diagnostics.
 */
const diagnosticsStartupOptions = {
	debugEnabled: false,
	frontendTraceEnabled: false,
	frontendErrorEnabled: true,
	backendLogEnabled: false,
};

initializeApiDiagnostics(diagnosticsStartupOptions);
initializeChatDiagnostics(diagnosticsStartupOptions);
initializeMarkdownDiffDiagnostics(diagnosticsStartupOptions);

try {
	ReactDOM.hydrateRoot(
		document,
		<StrictMode>
			<AppFatalBoundary>
				<HydratedRouter />
			</AppFatalBoundary>
		</StrictMode>,
		{
			onRecoverableError(error, info) {
				reportFrontendError(error, {
					phase: 'react.hydration_recoverable',
					componentStack: info.componentStack ?? '',
				});
			},
		}
	);
} catch (error) {
	reportFrontendError(error, {
		phase: 'react.hydrate_root',
	});

	renderFatalStartupScreen(error);
}
