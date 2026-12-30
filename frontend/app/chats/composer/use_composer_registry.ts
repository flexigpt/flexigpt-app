import { useCallback, useEffect, useRef } from 'react';

import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/spec/attachment';

import type { SessionConfiguration } from '@/appsdk/sessions/spec/base';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorExternalMessage } from '@/chats/composer/editor/editor_types';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';

interface PendingConfiguration {
	value: SessionConfiguration;
	resolve: () => void;
	reject: (error: unknown) => void;
}

interface PendingExternalMessage {
	value: EditorExternalMessage;
	resolve: (applied: boolean) => void;
	reject: (error: unknown) => void;
}

interface PendingStarter {
	value: ChatWorkflowStarter;
	resolve: (applied: boolean) => void;
	reject: (error: unknown) => void;
}

interface UseInputRegistryArgs {
	tabExists: (tabId: string) => boolean;
}

export function useInputRegistry({ tabExists }: UseInputRegistryArgs) {
	const inputRefs = useRef(new Map<string, ComposerBoxHandle | null>());
	const configurations = useRef(new Map<string, PendingConfiguration>());
	const starters = useRef(new Map<string, PendingStarter>());
	const externalMessages = useRef(new Map<string, PendingExternalMessage>());
	const drops = useRef(new Map<string, AttachmentsDroppedPayload[]>());
	const running = useRef(new Map<string, symbol>());
	const timer = useRef<number | undefined>(undefined);
	const mounted = useRef(true);

	const flushTab = useCallback(
		async function flushTabWork(tabId: string) {
			if (running.current.has(tabId)) {
				return;
			}

			const input = inputRefs.current.get(tabId);
			if (!input || !tabExists(tabId)) {
				return;
			}

			const token = Symbol(tabId);
			running.current.set(tabId, token);
			const isCurrent = () => mounted.current && tabExists(tabId) && running.current.get(tabId) === token;
			let waitingForInput = false;

			try {
				while (isCurrent()) {
					const currentInput = inputRefs.current.get(tabId);
					if (!currentInput) {
						break;
					}
					const configuration = configurations.current.get(tabId);
					if (configuration) {
						configurations.current.delete(tabId);
						try {
							await currentInput.restoreSessionConfiguration(configuration.value);
							if (!isCurrent()) {
								throw new Error('The composer restore was cancelled because its tab was disposed.');
							}
							configuration.resolve();
						} catch (error) {
							configuration.reject(error);
						}
						continue;
					}

					const starter = starters.current.get(tabId);
					if (starter) {
						starters.current.delete(tabId);
						try {
							const applied = await currentInput.loadWorkflowStarter(starter.value);
							starter.resolve(isCurrent() && applied);
						} catch (error) {
							starter.reject(error);
						}
						continue;
					}

					const message = externalMessages.current.get(tabId);
					if (message) {
						externalMessages.current.delete(tabId);
						try {
							const applied = await currentInput.loadExternalMessage(message.value);
							message.resolve(isCurrent() && applied);
						} catch (error) {
							message.reject(error);
						}
						continue;
					}

					const pendingDrops = drops.current.get(tabId);
					if (pendingDrops?.length) {
						if (!currentInput.applyAttachmentsDrop(pendingDrops[0])) {
							waitingForInput = true;
							break;
						}
						if (pendingDrops.length === 1) {
							drops.current.delete(tabId);
						} else {
							drops.current.set(tabId, pendingDrops.slice(1));
						}
						continue;
					}

					break;
				}
			} finally {
				if (running.current.get(tabId) === token) {
					running.current.delete(tabId);
				}
				const hasQueuedWork =
					configurations.current.has(tabId) ||
					starters.current.has(tabId) ||
					externalMessages.current.has(tabId) ||
					drops.current.has(tabId);
				if (!waitingForInput && mounted.current && tabExists(tabId) && inputRefs.current.has(tabId) && hasQueuedWork) {
					queueMicrotask(() => {
						void flushTabWork(tabId);
					});
				}
			}
		},
		[tabExists]
	);

	const flushPendingDrops = useCallback(() => {
		const tabIds = new Set([
			...configurations.current.keys(),
			...starters.current.keys(),
			...externalMessages.current.keys(),
			...drops.current.keys(),
		]);

		for (const tabId of tabIds) {
			void flushTab(tabId);
		}
	}, [flushTab]);

	const scheduleFlush = useCallback(() => {
		if (timer.current !== undefined) {
			return;
		}

		timer.current = window.setTimeout(() => {
			timer.current = undefined;
			flushPendingDrops();
		}, 0);
	}, [flushPendingDrops]);

	useEffect(() => {
		mounted.current = true;
		const pendingConfigurations = configurations.current;
		const pendingStarters = starters.current;
		const pendingExternalMessages = externalMessages.current;

		return () => {
			mounted.current = false;
			if (timer.current !== undefined) {
				window.clearTimeout(timer.current);
				timer.current = undefined;
			}
			for (const request of pendingConfigurations.values()) {
				request.resolve();
			}
			for (const request of pendingStarters.values()) {
				request.resolve(false);
			}

			for (const request of pendingExternalMessages.values()) {
				request.resolve(false);
			}
			pendingConfigurations.clear();
			pendingStarters.clear();

			pendingExternalMessages.clear();
		};
	}, []);

	const setInputRef = useCallback(
		(tabId: string, input: ComposerBoxHandle | null) => {
			if (input) {
				inputRefs.current.set(tabId, input);
				scheduleFlush();
			} else {
				inputRefs.current.delete(tabId);
			}
		},
		[scheduleFlush]
	);

	const queuePendingDrop = useCallback(
		(tabId: string, payload: AttachmentsDroppedPayload) => {
			drops.current.set(tabId, [...(drops.current.get(tabId) ?? []), payload]);
			scheduleFlush();
		},
		[scheduleFlush]
	);

	const tryApplyDropToTab = useCallback(
		(tabId: string, payload: AttachmentsDroppedPayload): boolean => {
			const input = inputRefs.current.get(tabId);
			if (
				!input ||
				!tabExists(tabId) ||
				running.current.has(tabId) ||
				configurations.current.has(tabId) ||
				starters.current.has(tabId) ||
				externalMessages.current.has(tabId) ||
				drops.current.has(tabId)
			) {
				return false;
			}
			return input.applyAttachmentsDrop(payload);
		},
		[tabExists]
	);

	const restoreSessionConfiguration = useCallback(
		(tabId: string, configuration: SessionConfiguration): Promise<void> => {
			configurations.current.get(tabId)?.resolve();

			return new Promise<void>((resolve, reject) => {
				configurations.current.set(tabId, { value: configuration, resolve, reject });
				scheduleFlush();
			});
		},
		[scheduleFlush]
	);

	const applyWorkflowStarterToComposer = useCallback(
		(tabId: string, starter: ChatWorkflowStarter): Promise<boolean> => {
			if (!tabExists(tabId)) {
				return Promise.resolve(false);
			}

			starters.current.get(tabId)?.resolve(false);
			return new Promise<boolean>((resolve, reject) => {
				starters.current.set(tabId, { value: starter, resolve, reject });
				scheduleFlush();
			});
		},
		[scheduleFlush, tabExists]
	);

	const loadExternalMessageForTab = useCallback(
		(tabId: string, message: EditorExternalMessage): Promise<boolean> => {
			if (!tabExists(tabId)) {
				return Promise.resolve(false);
			}

			externalMessages.current.get(tabId)?.resolve(false);
			return new Promise<boolean>((resolve, reject) => {
				externalMessages.current.set(tabId, { value: message, resolve, reject });
				scheduleFlush();
			});
		},
		[scheduleFlush, tabExists]
	);

	const resetComposerForNewConversation = useCallback(async (tabId: string) => {
		running.current.delete(tabId);
		configurations.current.get(tabId)?.resolve();
		starters.current.get(tabId)?.resolve(false);
		configurations.current.delete(tabId);
		starters.current.delete(tabId);
		externalMessages.current.get(tabId)?.resolve(false);
		externalMessages.current.delete(tabId);
		drops.current.delete(tabId);
		await inputRefs.current.get(tabId)?.resetForNewConversation();
	}, []);

	const disposeInputRuntime = useCallback((tabId: string) => {
		configurations.current.get(tabId)?.resolve();
		starters.current.get(tabId)?.resolve(false);
		configurations.current.delete(tabId);
		starters.current.delete(tabId);
		externalMessages.current.get(tabId)?.resolve(false);
		externalMessages.current.delete(tabId);
		drops.current.delete(tabId);
		running.current.delete(tabId);
		inputRefs.current.delete(tabId);
	}, []);

	return {
		inputRefs,
		setInputRef,
		tryApplyDropToTab,
		queuePendingDrop,
		flushPendingDrops,
		loadExternalMessageForTab,
		resetComposerForNewConversation,
		restoreSessionConfiguration,
		disposeInputRuntime,
		applyWorkflowStarterToComposer,
	};
}
