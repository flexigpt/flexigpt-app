import { createContext } from 'react';

export interface MarkdownCodeRendererSettings {
	isBusy: boolean;
	defaultCodeBlockExpanded: boolean;
}

export const MarkdownCodeRendererContext = createContext<MarkdownCodeRendererSettings>({
	isBusy: false,
	defaultCodeBlockExpanded: true,
});
