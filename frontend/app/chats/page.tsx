import { useEffect, useMemo, useRef } from 'react';

import { useSearchParams } from 'react-router';

import { PageFrame } from '@/appsdk/app/components/patterns/page_frame';
import { TabsWorkspace } from '@/appsdk/app/components/tabs/tabs_bar';
import { useTitleBarContent } from '@/appsdk/app/hooks/use_title_bar';

import type { ConversationAreaHandle } from '@/chats/conversation/conversation_area';
import type { ConversationSearchHandle } from '@/chats/search/conversation_search';
import { BusyDot } from '@/chats/components/busy_dot';
import { ConversationArea } from '@/chats/conversation/conversation_area';
import {
	parseChatWorkflowStarterSearchParams,
	removeChatWorkflowStarterSearchParams,
} from '@/chats/conversation/starter_intent';
import { chatDiagnostics } from '@/chats/lib/chat_diagnostics';
import { ConversationSearch } from '@/chats/search/conversation_search';
import { useChatsController } from '@/chats/tabs/use_chats_controller';
import { workflowSessionLabels } from '@/chats/workflowsession/conversation_labels';

// oxlint-disable-next-line no-restricted-exports
export default function ChatsPage() {
	const conversationAreaRef = useRef<ConversationAreaHandle | null>(null);
	const searchRef = useRef<ConversationSearchHandle | null>(null);

	const [searchParams, setSearchParams] = useSearchParams();
	const workflowStarterSearch = searchParams.toString();
	const appliedWorkflowStarterSearchRef = useRef<string | null>(null);
	const workflowStarter = useMemo(
		() => parseChatWorkflowStarterSearchParams(new URLSearchParams(workflowStarterSearch)),
		[workflowStarterSearch]
	);

	const {
		tabs,
		tabsRef,
		selectedTabId,
		mountedInputTabIds,
		initialScrollTopByTab,
		shortcutConfig,
		updateTab,
		selectTab,
		openNewTab,
		closeTab,
		renameTabTitle,
		handleSelectSession,
		getConversationForExport,
		tabBarItems,
		openConversationIds,
		openSessionForMCPAppMessage,
		searchRefreshKey,
		maxTabs,
		preloadWorkflowStarter,
		prepareSessionRuntimeForTab,
		discardPreparedSessionRuntimeForTab,
	} = useChatsController({
		conversationAreaRef,
		searchRef,
	});

	useEffect(() => {
		const onWindowError = (event: ErrorEvent) => {
			chatDiagnostics.reportError('chat.page.window-error', event.error ?? new Error(event.message), {
				filename: event.filename || undefined,
				line: event.lineno || undefined,
				column: event.colno || undefined,
			});
		};
		const onUnhandledRejection = (event: PromiseRejectionEvent) => {
			chatDiagnostics.reportError('chat.page.unhandled-rejection', event.reason);
		};

		window.addEventListener('error', onWindowError, true);
		window.addEventListener('unhandledrejection', onUnhandledRejection);

		return () => {
			window.removeEventListener('error', onWindowError, true);
			window.removeEventListener('unhandledrejection', onUnhandledRejection);
		};
	}, []);

	useEffect(() => {
		if (!workflowStarter) {
			appliedWorkflowStarterSearchRef.current = null;
			return;
		}

		if (appliedWorkflowStarterSearchRef.current === workflowStarterSearch) {
			return;
		}

		appliedWorkflowStarterSearchRef.current = workflowStarterSearch;

		void preloadWorkflowStarter(workflowStarter)
			.then(applied => {
				if (!applied) {
					appliedWorkflowStarterSearchRef.current = null;
					return;
				}

				const nextParams = removeChatWorkflowStarterSearchParams(new URLSearchParams(workflowStarterSearch));
				setSearchParams(nextParams, { replace: true });
			})
			.catch((error: unknown) => {
				chatDiagnostics.reportError('chat.workflow-starter.preload.failed', error);
				appliedWorkflowStarterSearchRef.current = null;
			});
	}, [preloadWorkflowStarter, setSearchParams, workflowStarter, workflowStarterSearch]);

	const titleBarSlots = useMemo(
		() => ({
			center: (
				<div className="mx-auto flex w-4/5 items-center justify-center">
					<ConversationSearch
						ref={searchRef}
						compact={true}
						onSelectSession={handleSelectSession}
						refreshKey={searchRefreshKey}
						openSessionIds={openConversationIds}
					/>
				</div>
			),
		}),
		[handleSelectSession, openConversationIds, searchRefreshKey]
	);

	useTitleBarContent(titleBarSlots);

	return (
		<PageFrame contentScrollable={false}>
			<TabsWorkspace
				tabs={tabBarItems}
				selectedTabId={selectedTabId}
				labels={{
					list: workflowSessionLabels.tabList,
					newTab: workflowSessionLabels.new,
					rename: workflowSessionLabels.rename,
				}}
				newTabHint={
					tabBarItems.length >= maxTabs
						? `${workflowSessionLabels.new} (reuses the scratch tab at the ${maxTabs}-tab limit)`
						: workflowSessionLabels.new
				}
				busyIndicator={<BusyDot />}
				onSelectTab={selectTab}
				onNewTab={openNewTab}
				onCloseTab={closeTab}
				onRenameTab={renameTabTitle}
			>
				<ConversationArea
					ref={conversationAreaRef}
					tabs={tabs}
					tabsRef={tabsRef}
					selectedTabId={selectedTabId}
					mountedInputTabIds={mountedInputTabIds}
					shortcutConfig={shortcutConfig}
					initialScrollTopByTab={initialScrollTopByTab}
					updateTab={updateTab}
					openSessionForMCPAppMessage={openSessionForMCPAppMessage}
					getConversationForExport={getConversationForExport}
					prepareSessionRuntimeForTab={prepareSessionRuntimeForTab}
					discardPreparedSessionRuntimeForTab={discardPreparedSessionRuntimeForTab}
				/>
			</TabsWorkspace>
		</PageFrame>
	);
}
