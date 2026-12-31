import type { Mermaid, MermaidConfig, RenderOptions } from 'mermaid';

let mermaidPromise: Promise<Mermaid> | null = null;

function loadMermaid(): Promise<Mermaid> {
	if (!mermaidPromise) {
		mermaidPromise = import('mermaid')
			.then(({ default: mermaid }) => {
				mermaid.initialize({
					startOnLoad: false,
					suppressErrorRendering: true,
					// Static hex/RGB in exported SVGs; dataAst must be explicit because lean-parsed diagrams (e.g. flowchart) omit it by default in v13.
					output: { cssVariables: false, dataAst: true },
				});
				return mermaid;
			})
			.catch((error: unknown) => {
				mermaidPromise = null;
				throw error;
			});
	}

	return mermaidPromise;
}

/**
 * Mermaid is loaded when the first eligible preview is rendered.
 *
 * Site-wide defaults are initialized once; per-diagram options are passed
 * directly to mermaid.render() so concurrent renders do not clobber config.
 */
export async function renderMermaidQueued(id: string, code: string, config: MermaidConfig) {
	const mermaid = await loadMermaid();
	return mermaid.render(id, code, { config });
}

export async function prepareMermaid(code: string, options?: RenderOptions) {
	const mermaid = await loadMermaid();
	return mermaid.prepare(code, options);
}
