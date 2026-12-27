import type { ComponentType } from 'react';
import type { Components } from 'react-markdown';

import type { Pluggable } from 'unified';

import type {
	MarkdownCodeAction,
	MarkdownCodePreview,
	MarkdownCodeSettings,
	MarkdownConfig,
	MarkdownDefaults,
	MarkdownDiffAdapter,
	MarkdownErrorFallbackProps,
	MarkdownFenceRenderer,
	MarkdownHighlighter,
	MarkdownPlugin,
	MarkdownStreamingSettings,
	MarkdownURLOpener,
} from '@/appsdk/app/components/markdown_v2/core/contracts';
import { compileMarkdownPipelines } from '@/appsdk/app/components/markdown_v2/core/pipeline';

function mergeDefined<T extends object>(target: T, source?: Partial<T>): void {
	if (!source) {
		return;
	}

	for (const key of Object.keys(source) as Array<keyof T>) {
		const value = source[key];

		if (value !== undefined) {
			target[key] = value;
		}
	}
}

/**
 * Named registration order is deterministic.
 *
 * A replacement keeps the original registration position, which is
 * important for syntax transformations.
 */
function resolvePlugins(input: readonly MarkdownPlugin[]): MarkdownPlugin[] {
	const plugins: MarkdownPlugin[] = [];
	const named = new Map<string, number>();

	for (const plugin of input) {
		if (plugin.name === undefined) {
			plugins.push(plugin);
			continue;
		}

		if (!plugin.name.trim()) {
			throw new Error('Markdown plugin names must not be empty.');
		}

		const index = named.get(plugin.name);

		if (index === undefined) {
			named.set(plugin.name, plugins.length);
			plugins.push(plugin);
		} else {
			plugins[index] = plugin;
		}
	}

	return plugins;
}

function mergeRegistry<T>(
	target: Map<string, T>,
	source?: Readonly<Record<string, T | null>>,
	normalize = false
): void {
	if (!source) {
		return;
	}

	for (const [name, value] of Object.entries(source)) {
		if (!name.trim()) {
			throw new Error('Markdown registry names must not be empty.');
		}

		const key = normalize ? name.toLowerCase() : name;

		if (value === null) {
			target.delete(key);
		} else {
			target.set(key, value);
		}
	}
}

function validateStreaming(settings: MarkdownStreamingSettings): void {
	const budgets = [
		['maxCharacters', settings.maxCharacters],
		['maxLines', settings.maxLines],
		['maxMarkers', settings.maxMarkers],
	] as const;

	for (const [key, value] of budgets) {
		if (!Number.isSafeInteger(value) || value <= 0) {
			throw new RangeError(`${key} must be a positive integer.`);
		}
	}

	if (!Number.isSafeInteger(settings.intervalMs) || settings.intervalMs < 0 || settings.intervalMs > 2_147_483_647) {
		throw new RangeError('intervalMs must be a valid timer duration.');
	}

	if (settings.cardMode !== 'plain' && settings.cardMode !== 'bounded') {
		throw new Error('Unsupported Markdown streaming mode.');
	}
}

/**
 * Compile an independent configuration without modifying global
 * registries or any other Markdown application.
 */
export function compileMarkdownConfig(...input: readonly MarkdownPlugin[]): MarkdownConfig {
	const plugins = resolvePlugins(input);

	const defaults: MarkdownDefaults = {
		align: 'left',
		hideMermaidCode: false,
		hideH1Title: false,
		defaultCodeBlockExpanded: true,
	};

	const streaming: MarkdownStreamingSettings = {
		cardMode: 'plain',
		maxCharacters: 128_000,
		maxLines: 16_384,
		maxMarkers: 8192,
		intervalMs: 32,
	};

	const code: MarkdownCodeSettings = {
		copy: true,
		download: true,
		viewportMargin: '800px 0px',
	};

	const components: Omit<Components, 'pre'> = {};

	const fences = new Map<string, MarkdownFenceRenderer>();

	const previews = new Map<string, MarkdownCodePreview>();

	const actions = new Map<string, MarkdownCodeAction>();

	let rawHtml: Pluggable | null = null;
	let codeBlock: MarkdownFenceRenderer | null = null;
	let highlighter: MarkdownHighlighter | null = null;
	let diff: MarkdownDiffAdapter | null = null;
	let openExternalURL: MarkdownURLOpener | null = null;
	let errorFallback: ComponentType<MarkdownErrorFallbackProps> | null = null;

	for (const plugin of plugins) {
		mergeDefined(defaults, plugin.defaults);
		mergeDefined(streaming, plugin.streaming);
		mergeDefined(code, plugin.code);

		mergeRegistry(fences, plugin.fences);
		mergeRegistry(previews, plugin.previews, true);
		mergeRegistry(actions, plugin.codeActions);

		if (plugin.components) {
			Object.assign(components, plugin.components);
		}

		if (plugin.rawHtml !== undefined) {
			rawHtml = plugin.rawHtml;
		}

		if (plugin.codeBlock !== undefined) {
			codeBlock = plugin.codeBlock;
		}

		if (plugin.highlighter !== undefined) {
			highlighter = plugin.highlighter;
		}

		if (plugin.diff !== undefined) {
			diff = plugin.diff;
		}

		if (plugin.openExternalURL !== undefined) {
			openExternalURL = plugin.openExternalURL;
		}

		if (plugin.errorFallback !== undefined) {
			errorFallback = plugin.errorFallback;
		}
	}

	validateStreaming(streaming);

	/*
	 * Languages are supplied by Markdown. A null-prototype registry
	 * prevents inherited object properties from becoming renderers.
	 */
	const fenceRegistry: Record<string, MarkdownFenceRenderer> = Object.create(null);

	for (const [language, renderer] of fences) {
		fenceRegistry[language] = renderer;
	}

	for (const [language, preview] of previews) {
		previews.set(language, Object.freeze({ ...preview }));
	}

	return Object.freeze({
		defaults: Object.freeze(defaults),
		streaming: Object.freeze(streaming),
		code: Object.freeze(code),

		components: Object.freeze({
			...components,
		}),

		fences: Object.freeze(fenceRegistry),

		previewFor: (language: string) => previews.get(language.toLowerCase()),

		codeActions: Object.freeze(
			Array.from(actions, ([id, Component]) =>
				Object.freeze({
					id,
					Component,
				})
			)
		),

		codeBlock,
		highlighter,
		diff,
		openExternalURL,
		errorFallback,

		pipelines: compileMarkdownPipelines(plugins, rawHtml),
	});
}
