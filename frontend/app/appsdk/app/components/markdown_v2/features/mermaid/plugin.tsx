import type { MarkdownPlugin, MarkdownPreviewProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { MermaidDiagram } from '@/appsdk/app/components/markdown_v2/features/mermaid/mermaid_diagram_card';

export interface MarkdownMermaidOptions {
	defaultThemeMode?: 'auto' | 'light' | 'dark';
	showThemeToggle?: boolean;
	securityLevel?: 'strict' | 'loose';
	expandOnError?: boolean;
}

/**
 * Mermaid is registered as a preview rather than a full fence
 * replacement. The ordinary code block remains available.
 */
export function createMermaidPlugin({
	defaultThemeMode = 'auto',
	showThemeToggle = true,
	securityLevel = 'loose',
	expandOnError = true,
}: MarkdownMermaidOptions = {}): MarkdownPlugin {
	function MermaidPreview({ code, onRenderStatusChange }: MarkdownPreviewProps) {
		return (
			<MermaidDiagram
				code={code}
				defaultThemeMode={defaultThemeMode}
				showThemeToggle={showThemeToggle}
				securityLevel={securityLevel}
				onRenderStatusChange={onRenderStatusChange}
			/>
		);
	}

	return {
		name: 'mermaid',

		previews: {
			mermaid: {
				Component: MermaidPreview,

				errorLabel: 'Mermaid syntax error',

				defaultExpanded: false,

				expandOnError: () => expandOnError,
			},
		},
	};
}

export const mermaidPlugin = createMermaidPlugin();
