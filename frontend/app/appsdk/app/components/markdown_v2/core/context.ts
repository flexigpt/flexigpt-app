import { createContext, useContext } from 'react';

import type { MarkdownConfig } from '@/appsdk/app/components/markdown_v2/core/contracts';

export const MarkdownRuntimeContext = createContext<MarkdownConfig | null>(null);

/**
 * All internal components consume the configuration selected by their
 * renderer instance.
 */
export function useRendererConfig(): MarkdownConfig {
	const config = useContext(MarkdownRuntimeContext);

	if (!config) {
		throw new Error('Markdown renderer configuration is unavailable.');
	}

	return config;
}
