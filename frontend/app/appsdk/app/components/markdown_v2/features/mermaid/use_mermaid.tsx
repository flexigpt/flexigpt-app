import type { MermaidConfig } from 'mermaid';

// oxlint-disable-next-line typescript/consistent-type-imports
type MermaidAPI = (typeof import('mermaid'))['default'];

type RenderResult = Awaited<ReturnType<MermaidAPI['render']>>;

let queue: Promise<void> = Promise.resolve();

/**
 * Mermaid is loaded when the first eligible preview is rendered.
 *
 * Initialization and rendering are serialized. A failed render does
 * not prevent subsequent diagrams from being rendered.
 */
export function renderMermaidQueued(id: string, code: string, config: MermaidConfig): Promise<RenderResult> {
	const task = async (): Promise<RenderResult> => {
		const { default: mermaid } = await import('mermaid');

		/*
		 * Mermaid configuration is mutable at library level.
		 * Apply the complete requested configuration for each job.
		 */
		mermaid.initialize(config);

		return mermaid.render(id, code);
	};

	const result = queue.then(task);

	// oxlint-disable-next-line promise/prefer-catch
	queue = result.then(
		() => undefined,
		() => undefined
	);

	return result;
}
