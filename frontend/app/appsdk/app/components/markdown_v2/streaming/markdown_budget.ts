import type { MarkdownStreamingSettings } from '@/appsdk/app/components/markdown_v2/core/contracts';

const MARKUP_CHARACTERS = '*_~`|<>[]$\\';

/**
 * Bound temporary parser work while streamed content is changing.
 *
 * These limits never apply to settled documents.
 */
export function exceedsStreamingMarkdownBudget(text: string, settings: Readonly<MarkdownStreamingSettings>): boolean {
	if (text.length > settings.maxCharacters) {
		return true;
	}

	let lines = 1;
	let markers = 0;

	for (const character of text) {
		if (character === '\n' && ++lines > settings.maxLines) {
			return true;
		}

		if (MARKUP_CHARACTERS.includes(character) && ++markers > settings.maxMarkers) {
			return true;
		}
	}

	return false;
}
