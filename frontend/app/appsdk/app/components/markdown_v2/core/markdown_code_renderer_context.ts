import { createContext } from 'react';

import type { DiffPathCacheSnapshot } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';

export interface MarkdownCodeRendererSettings {
	isBusy: boolean;
	hideMermaidCode: boolean;
	diffPathCache?: DiffPathCacheSnapshot;
	diffPathCacheReady: boolean;
	defaultCodeBlockExpanded: boolean;
}

export const MarkdownCodeRendererContext = createContext<MarkdownCodeRendererSettings>({
	isBusy: false,
	hideMermaidCode: false,
	diffPathCacheReady: true,
	defaultCodeBlockExpanded: true,
});
