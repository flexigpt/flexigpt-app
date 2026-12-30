import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { UISelectedToolStoreChoice, UIToolCatalogEntry, UIToolStoreChoice } from '@/appsdk/tools/spec/ui_tool';
import { ToolImplType, ToolStoreChoiceType } from '@/appsdk/tools/spec/tool';

import { toolIdentityKey } from '@/chats/composer/tools/lib/identity_utils';
import { uiToolChoiceFromCatalogEntry } from '@/chats/composer/tools/lib/tool_choice_utils';
import { computeToolUserArgsStatus } from '@/chats/composer/tools/lib/tool_userargs_utils';

export type WebSearchChoiceTemplate = Omit<UIToolStoreChoice, 'choiceID'> & {
	toolType: ToolStoreChoiceType.WebSearch;
};

export function normalizeWebSearchChoiceTemplates(
	templates: WebSearchChoiceTemplate[] | null | undefined
): WebSearchChoiceTemplate[] {
	return templates?.length ? [templates[0]] : [];
}

export function webSearchTemplateFromChoice(choice: UIToolStoreChoice): WebSearchChoiceTemplate {
	if (choice.toolType !== ToolStoreChoiceType.WebSearch || choice.implementationKind !== ToolImplType.SDK) {
		throw new Error('The selected tool is not a provider web-search tool.');
	}

	const { choiceID: _choiceID, ...template } = choice;
	return {
		...template,
		toolType: ToolStoreChoiceType.WebSearch,
		autoExecute: false,
	};
}

export function webSearchTemplateFromToolListItem(item: UIToolCatalogEntry): WebSearchChoiceTemplate {
	return webSearchTemplateFromChoice(uiToolChoiceFromCatalogEntry(item, false));
}

function getEligibleWebSearchTools(tools: UIToolCatalogEntry[]): UIToolCatalogEntry[] {
	return tools.filter(item => {
		const implementation = item.toolDefinition.implementation;
		return implementation.kind === ToolImplType.SDK && implementation.sdkToolType === ToolStoreChoiceType.WebSearch;
	});
}

export function buildWebSearchChoicesForSubmit(templates: WebSearchChoiceTemplate[]): UIToolStoreChoice[] {
	return normalizeWebSearchChoiceTemplates(templates).map(template => ({
		...template,
		choiceID: getUUIDv7(),
	}));
}

export function webSearchIdentityKey(value: Pick<UISelectedToolStoreChoice, 'target'>): string {
	return toolIdentityKey(value.target);
}

export function getWebSearchConfiguration(
	templates: WebSearchChoiceTemplate[],
	tools: UIToolCatalogEntry[],
	catalogReady: boolean
) {
	const eligible = catalogReady ? getEligibleWebSearchTools(tools) : [];
	const active = templates[0];
	const item = active
		? eligible.find(candidate => webSearchIdentityKey(candidate) === webSearchIdentityKey(active))
		: undefined;
	const status = item
		? computeToolUserArgsStatus(item.toolDefinition.userArgSchema, active?.userArgSchemaInstance)
		: undefined;

	return {
		eligible,
		active,
		item,
		status,
		blocked: Boolean(active && (!catalogReady || !item || (status?.hasSchema && !status.isSatisfied))),
	};
}
