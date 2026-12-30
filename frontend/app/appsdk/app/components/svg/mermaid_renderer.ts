import type { MermaidConfig } from 'mermaid';

let queue: Promise<void> = Promise.resolve();
let initializedConfig: string | undefined;

/**
 * Mermaid is loaded when the first eligible preview is rendered.
 *
 * Initialization and rendering are serialized. A failed render does
 * not prevent subsequent diagrams from being rendered.
 */
export function renderMermaidQueued(id: string, code: string, config: MermaidConfig) {
	const result = queue.then(async () => {
		const { default: mermaid } = await import('mermaid');

		const configKey = JSON.stringify(config);

		if (configKey !== initializedConfig) {
			mermaid.initialize(config);
			initializedConfig = configKey;
		}

		return mermaid.render(id, code);
	});

	// Preserve rejection for the caller, but keep the queue usable.
	queue = result.then(() => undefined).catch(() => undefined);

	return result;
}
