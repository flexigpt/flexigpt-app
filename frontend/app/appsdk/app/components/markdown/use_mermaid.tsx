import type { MermaidConfig } from 'mermaid';
import mermaid from 'mermaid';

type RenderResult = Awaited<ReturnType<typeof mermaid.render>>;

let queue: Promise<unknown> = Promise.resolve();
let lastInitKey: string | null = null;

function makeInitKey(config: MermaidConfig): string {
	// Only include parts that impact SVG output
	const keyObj = {
		theme: config.theme,
		securityLevel: config.securityLevel,
		suppressErrorRendering: config.suppressErrorRendering,
		// themeVariables is common for controlling background etc.
		themeVariables: config.themeVariables ?? null,
	};
	return JSON.stringify(keyObj);
}

export function renderMermaidQueued(id: string, code: string, config: MermaidConfig): Promise<RenderResult> {
	const task = async () => {
		const initKey = makeInitKey(config);
		if (initKey !== lastInitKey) {
			mermaid.initialize(config);
			lastInitKey = initKey;
		}
		return mermaid.render(id, code);
	};

	const result = queue.then(task);
	// Keep queue alive even if one render fails
	queue = result.catch(() => undefined);
	return result;
}
