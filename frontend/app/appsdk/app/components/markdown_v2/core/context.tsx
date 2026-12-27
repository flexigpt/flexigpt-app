// oxlint-disable react/only-export-components

import { createContext, useContext } from 'react';

import type { MarkdownConfig, MarkdownProviderProps } from '@/appsdk/app/components/markdown_v2/core/contracts';

const RuntimeConfigContext = createContext<MarkdownConfig | null>(null);

/**
 * All internal components consume the configuration selected by their
 * renderer instance.
 */
export function MarkdownRuntimeProvider({ config, children }: MarkdownProviderProps) {
	return <RuntimeConfigContext.Provider value={config}>{children}</RuntimeConfigContext.Provider>;
}

export function useRendererConfig(): MarkdownConfig {
	const config = useContext(RuntimeConfigContext);

	if (!config) {
		throw new Error('Markdown renderer configuration is unavailable.');
	}

	return config;
}
