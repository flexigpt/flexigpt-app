import type { Dispatch, SetStateAction } from 'react';

import type { ToolArgsTarget } from '@/appsdk/tools/spec/tool';
import { toolIdentityKey } from '@/appsdk/tools/lib/tool_identity';
import { computeToolUserArgsStatus } from '@/appsdk/tools/lib/tool_user_args';
import type { ToolComposerCatalogState } from '@/appsdk/tools/components/toolcomposer/hooks/use_composer_tool_catalog';
import type { ToolComposerStateEntry } from '@/appsdk/tools/components/toolcomposer/lib/tool_composer_state';
import type { WebSearchChoiceTemplate } from '@/appsdk/tools/components/toolcomposer/lib/web_search';
import type { ToolComposerAttachedEntry } from '@/appsdk/tools/components/toolcomposer/toolcomposer_types';
import { ToolUserArgsModal } from '@/appsdk/tools/components/toolcomposer/tool_user_args_modal';

interface ToolArgsModalHostProps {
	attachedToolEntries: ToolComposerAttachedEntry[];
	setAttachedToolUserArgSchemaInstance: (selectionID: string, value: string) => void;
	composerToolsState: ToolComposerStateEntry[];
	setComposerToolsState: Dispatch<SetStateAction<ToolComposerStateEntry[]>>;
	toolArgsTarget: ToolArgsTarget | null;
	setToolArgsTarget: Dispatch<SetStateAction<ToolArgsTarget | null>>;
	recomputeAttachedToolArgsBlocked: () => void;
	webSearchTemplates: WebSearchChoiceTemplate[];
	setWebSearchTemplates: Dispatch<SetStateAction<WebSearchChoiceTemplate[]>>;
	toolCatalog: ToolComposerCatalogState;
}

export function ToolArgsModalHost(props: ToolArgsModalHostProps) {
	const target = props.toolArgsTarget;
	const close = () => {
		props.setToolArgsTarget(null);
	};

	if (!target) {
		return null;
	}

	if (target.kind === 'attached') {
		const entry = props.attachedToolEntries.find(value => value.selectionID === target.selectionID);
		if (!entry) {
			return null;
		}
		return (
			<ToolUserArgsModal
				isOpen
				onClose={close}
				toolLabel={entry.displayName || entry.target.name}
				schema={entry.toolSnapshot?.userArgSchema}
				existingInstance={entry.userArgSchemaInstance}
				modalIdentity={`attached:${entry.selectionID}`}
				loadError={entry.toolSnapshot ? undefined : 'The attached Tool definition is unavailable.'}
				onSave={value => {
					props.setAttachedToolUserArgSchemaInstance(entry.selectionID, value);
					props.recomputeAttachedToolArgsBlocked();
				}}
			/>
		);
	}

	if (target.kind === 'composer') {
		const entry = props.composerToolsState.find(value => value.key === target.key);
		if (!entry) {
			return null;
		}
		return (
			<ToolUserArgsModal
				isOpen
				onClose={close}
				toolLabel={entry.toolStoreChoice.displayName || entry.toolStoreChoice.target.name}
				schema={entry.toolDefinition?.userArgSchema}
				existingInstance={entry.toolStoreChoice.userArgSchemaInstance}
				modalIdentity={`composer:${entry.key}`}
				isLoading={!entry.toolDefinition && !entry.toolLoadError}
				loadError={entry.toolLoadError}
				onSave={value => {
					props.setComposerToolsState(previous =>
						previous.map(candidate =>
							candidate.key === entry.key
								? {
										...candidate,
										toolStoreChoice: {
											...candidate.toolStoreChoice,
											userArgSchemaInstance: value,
										},
										argStatus: candidate.toolDefinition
											? computeToolUserArgsStatus(candidate.toolDefinition.userArgSchema, value)
											: candidate.argStatus,
									}
								: candidate
						)
					);
				}}
			/>
		);
	}

	const active = props.webSearchTemplates[0];
	if (!active) {
		return null;
	}
	const key = toolIdentityKey(active.target);
	const item = props.toolCatalog.data.find(v => toolIdentityKey(v.target) === key);
	const loading = props.toolCatalog.loading || props.toolCatalog.isRefreshing;
	const error = props.toolCatalog.error
		? 'The Tool catalog could not be loaded. Refresh the Tools picker.'
		: props.toolCatalog.hasResolved && !loading && !item
			? 'This web-search Tool is unavailable. Remove it or select an available Tool.'
			: undefined;

	return (
		<ToolUserArgsModal
			isOpen
			onClose={close}
			toolLabel={item?.toolDefinition.displayName || active.displayName || active.target.name}
			schema={item?.toolDefinition.userArgSchema}
			existingInstance={active.userArgSchemaInstance}
			modalIdentity={`web-search:${key}`}
			isLoading={loading || !props.toolCatalog.hasResolved}
			loadError={error}
			onSave={value => {
				props.setWebSearchTemplates(previous =>
					previous.map(template =>
						toolIdentityKey(template.target) === key ? { ...template, userArgSchemaInstance: value } : template
					)
				);
			}}
		/>
	);
}
