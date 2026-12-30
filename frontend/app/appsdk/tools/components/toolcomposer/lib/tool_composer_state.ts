import type { ToolView } from '@/appsdk/tools/spec/tool';
import type { UIToolStoreChoice, UIToolUserArgsStatus } from '@/appsdk/tools/spec/ui_tool';
import { ToolStoreChoiceType } from '@/appsdk/tools/spec/tool';
import { toolIdentityKey } from '@/appsdk/tools/lib/tool_identity';

export interface ToolComposerStateEntry {
	key: string;
	toolStoreChoice: UIToolStoreChoice;
	enabled: boolean;
	toolDefinition?: ToolView;
	toolLoadError?: string;
	argStatus?: UIToolUserArgsStatus;
}

/**
 * Converts frontend-enriched Tool choices into Composer-local state.
 *
 * Resolution occurs later through the Tool Composer hook. Web Search choices
 * have a separate single-selection state and are not included here.
 */
export function toolStoreChoicesToComposerState(choices: UIToolStoreChoice[]): ToolComposerStateEntry[] {
	const output: ToolComposerStateEntry[] = [];
	const seen = new Set<string>();

	for (const choice of choices ?? []) {
		if (choice.toolType === ToolStoreChoiceType.WebSearch) {
			continue;
		}

		const key = toolIdentityKey(choice.target);

		if (!seen.has(key)) {
			seen.add(key);
			output.push({
				key,
				toolStoreChoice: choice,
				enabled: true,
			});
		}
	}

	return output;
}

/**
 * Produces enabled non-Web-Search choices for the next Composer request.
 */
export function composerStateToToolChoices(entries: ToolComposerStateEntry[]): UIToolStoreChoice[] {
	const output: UIToolStoreChoice[] = [];
	const seen = new Set<string>();

	for (const entry of entries ?? []) {
		const choice = entry.toolStoreChoice;

		if (!entry.enabled || choice.toolType === ToolStoreChoiceType.WebSearch) {
			continue;
		}

		const key = toolIdentityKey(choice.target);

		if (!seen.has(key)) {
			seen.add(key);
			output.push(choice);
		}
	}

	return output;
}

/**
 * Retains existing Composer state while enabling choices admitted after a
 * successful request. Existing state is replaced only for the same Tool.
 */
export function mergeComposerStateWithChoices(
	previous: ToolComposerStateEntry[],
	choices: UIToolStoreChoice[]
): ToolComposerStateEntry[] {
	if (!choices?.length) {
		return previous;
	}

	const next = [...previous];
	const indexes = new Map(next.map((entry, index) => [entry.key, index]));

	for (const choice of choices) {
		if (choice.toolType === ToolStoreChoiceType.WebSearch) {
			continue;
		}

		const key = toolIdentityKey(choice.target);
		const index = indexes.get(key);

		if (index !== undefined) {
			next[index] = {
				...next[index],
				enabled: true,
				toolStoreChoice: choice,
			};
			continue;
		}

		indexes.set(key, next.length);
		next.push({
			key,
			toolStoreChoice: choice,
			enabled: true,
		});
	}

	return next;
}
