import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { toolAppAPI } from '@/appsdk/app/spec/appapi';
import { areComparableValuesEqual } from '@/appsdk/app/lib/compare_utils';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { resolveStateUpdate } from '@/appsdk/app/lib/hook_utils';

import type { ResolvedToolView } from '@/appsdk/tools/spec/tool';
import type { UIToolStoreChoice } from '@/appsdk/tools/spec/ui_tool';
import { ToolStoreChoiceType } from '@/appsdk/tools/spec/tool';
import { uiToolStoreChoiceFromSelection } from '@/appsdk/tools/lib/tool_choice';
import { toolIdentityKey } from '@/appsdk/tools/lib/tool_identity';
import { computeToolUserArgsStatus } from '@/appsdk/tools/lib/tool_user_args';
import type { ToolComposerStateEntry } from '@/appsdk/tools/components/toolcomposer/lib/tool_composer_state';
import type { WebSearchChoiceTemplate } from '@/appsdk/tools/components/toolcomposer/lib/web_search';
import type { ToolComposerAttachedEntry } from '@/appsdk/tools/components/toolcomposer/toolcomposer_types';
import { toolStoreChoicesToComposerState } from '@/appsdk/tools/components/toolcomposer/lib/tool_composer_state';
import {
	normalizeWebSearchChoiceTemplates,
	webSearchTemplateFromChoice,
} from '@/appsdk/tools/components/toolcomposer/lib/web_search';

interface UseComposerToolConfigArgs {
	getAttachedToolEntries: (uniqueByIdentity?: boolean) => ToolComposerAttachedEntry[];
}

/**
 * Owns Tool Composer-local selection state and deferred Tool definition
 * hydration. It does not inspect an editor or submit a request.
 */
export function useComposerToolConfig({ getAttachedToolEntries }: UseComposerToolConfigArgs): {
	composerToolsState: ToolComposerStateEntry[];
	getSelectionRevision: () => number;
	setComposerToolsState: Dispatch<SetStateAction<ToolComposerStateEntry[]>>;
	webSearchTemplates: WebSearchChoiceTemplate[];
	setWebSearchTemplates: Dispatch<SetStateAction<WebSearchChoiceTemplate[]>>;
	toolArgsBlocked: boolean;
	recomputeAttachedToolArgsBlocked: () => void;
	clearAttachedToolValidation: () => void;
	applyComposerToolsFromChoices: (tools: UIToolStoreChoice[]) => void;
	applyWebSearchFromChoices: (tools: UIToolStoreChoice[]) => void;
} {
	const mountedRef = useRef(true);
	const [composerToolsState, setComposerToolsStateRaw] = useState<ToolComposerStateEntry[]>([]);
	const composerStateRef = useRef<ToolComposerStateEntry[]>([]);
	const [webSearchTemplates, setWebSearchTemplatesRaw] = useState<WebSearchChoiceTemplate[]>([]);
	const webSearchRef = useRef<WebSearchChoiceTemplate[]>([]);
	const [attachedBlocked, setAttachedBlocked] = useState(false);
	const selectionRevisionRef = useRef(0);
	const getSelectionRevision = useCallback(() => selectionRevisionRef.current, []);

	const resolvedCacheRef = useRef(new Map<string, ResolvedToolView>());
	const inFlightRef = useRef(new Set<string>());

	useEffect(() => {
		mountedRef.current = true;

		return () => {
			mountedRef.current = false;
		};
	}, []);

	const commitComposerState = useCallback((entries: ToolComposerStateEntry[]) => {
		composerStateRef.current = entries;
		setComposerToolsStateRaw(entries);
	}, []);

	const primeFromCache = useCallback((entries: ToolComposerStateEntry[]) => {
		return entries.map(entry => {
			const key = toolIdentityKey(entry.toolStoreChoice.target);
			const resolved = resolvedCacheRef.current.get(key);
			const definition = resolved?.tool ?? entry.toolDefinition;

			if (!definition) {
				return entry;
			}

			const choice = resolved ? uiToolStoreChoiceFromSelection(entry.toolStoreChoice, resolved) : entry.toolStoreChoice;

			return {
				...entry,
				toolStoreChoice: {
					...choice,
					artifactRevision: entry.toolStoreChoice.artifactRevision,
					definitionDigest: entry.toolStoreChoice.definitionDigest,
				},
				toolDefinition: definition,
				toolLoadError: undefined,
				argStatus: computeToolUserArgsStatus(definition.userArgSchema, choice.userArgSchemaInstance),
			};
		});
	}, []);

	const hydrateMissing = useCallback(
		(entries: ToolComposerStateEntry[]) => {
			for (const entry of entries) {
				const target = entry.toolStoreChoice.target;
				const key = toolIdentityKey(target);

				if (entry.toolDefinition || resolvedCacheRef.current.has(key) || inFlightRef.current.has(key)) {
					continue;
				}

				inFlightRef.current.add(key);

				void (async () => {
					try {
						const resolved = await toolAppAPI.resolveToolTarget(target);

						if (!mountedRef.current) {
							return;
						}

						resolvedCacheRef.current.set(key, resolved);
						commitComposerState(primeFromCache(composerStateRef.current));
					} catch (error) {
						if (!mountedRef.current) {
							return;
						}

						const message = getErrorMessage(error, 'The selected Tool could not be resolved.');

						commitComposerState(
							composerStateRef.current.map(current =>
								toolIdentityKey(current.toolStoreChoice.target) === key && !current.toolDefinition
									? { ...current, toolLoadError: message }
									: current
							)
						);
					} finally {
						inFlightRef.current.delete(key);
					}
				})();
			}
		},
		[commitComposerState, primeFromCache]
	);

	const setComposerToolsState = useCallback<Dispatch<SetStateAction<ToolComposerStateEntry[]>>>(
		update => {
			selectionRevisionRef.current += 1;

			const next = primeFromCache(resolveStateUpdate(update, composerStateRef.current));

			commitComposerState(next);
			hydrateMissing(next);
		},
		[commitComposerState, hydrateMissing, primeFromCache]
	);

	const setWebSearchTemplates = useCallback<Dispatch<SetStateAction<WebSearchChoiceTemplate[]>>>(update => {
		const previous = webSearchRef.current;
		const next = normalizeWebSearchChoiceTemplates(resolveStateUpdate(update, previous));

		if (areComparableValuesEqual(previous, next)) {
			return;
		}

		selectionRevisionRef.current += 1;
		webSearchRef.current = next;
		setWebSearchTemplatesRaw(next);
	}, []);

	const recomputeAttachedToolArgsBlocked = useCallback(() => {
		const blocked = getAttachedToolEntries(false).some(entry => {
			if (!entry.toolSnapshot) {
				return true;
			}

			const status = computeToolUserArgsStatus(entry.toolSnapshot.userArgSchema, entry.userArgSchemaInstance);

			return status.hasSchema && !status.isSatisfied;
		});

		setAttachedBlocked(previous => (previous === blocked ? previous : blocked));
	}, [getAttachedToolEntries]);

	const clearAttachedToolValidation = useCallback(() => {
		setAttachedBlocked(false);
	}, []);

	const composerStateBlocked = useMemo(
		() =>
			composerToolsState.some(entry => {
				if (!entry.enabled) {
					return false;
				}

				if (!entry.toolDefinition || entry.toolLoadError) {
					return true;
				}

				const status =
					entry.argStatus ??
					computeToolUserArgsStatus(entry.toolDefinition.userArgSchema, entry.toolStoreChoice.userArgSchemaInstance);

				return status.hasSchema && !status.isSatisfied;
			}),
		[composerToolsState]
	);

	const applyComposerToolsFromChoices = useCallback(
		(tools: UIToolStoreChoice[]) => {
			setComposerToolsState(toolStoreChoicesToComposerState(tools));
		},
		[setComposerToolsState]
	);

	const applyWebSearchFromChoices = useCallback(
		(tools: UIToolStoreChoice[]) => {
			setWebSearchTemplates(
				(tools ?? [])
					.filter(tool => tool.toolType === ToolStoreChoiceType.WebSearch)
					.map(tool => webSearchTemplateFromChoice(tool))
			);
		},
		[setWebSearchTemplates]
	);

	return {
		composerToolsState,
		getSelectionRevision,
		setComposerToolsState,
		webSearchTemplates,
		setWebSearchTemplates,
		toolArgsBlocked: attachedBlocked || composerStateBlocked,
		recomputeAttachedToolArgsBlocked,
		clearAttachedToolValidation,
		applyComposerToolsFromChoices,
		applyWebSearchFromChoices,
	};
}
