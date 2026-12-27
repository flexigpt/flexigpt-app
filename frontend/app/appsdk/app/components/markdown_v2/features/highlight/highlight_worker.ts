/// <reference lib="webworker" />

import type { BundledLanguage, Highlighter } from 'shiki';
import { bundledLanguages, createHighlighter } from 'shiki';

import type {
	HighlightRequest,
	HighlightResponse,
} from '@/appsdk/app/components/markdown_v2/features/highlight/highlight_protocol';

const THEME = 'monokai';

/**
 * Preserve the existing initial grammar selection.
 *
 * Shiki provides some language aliases through their canonical
 * registration. Filter against the installed bundled registry instead
 * of passing unsupported identifiers through an unchecked cast.
 */
const baseLanguages: readonly string[] = [
	'bash',
	'c',
	'c#',
	'c++',
	'cpp',
	'css',
	'dart',
	'go',
	'html',
	'java',
	'javascript',
	'js',
	'jsx',
	'json',
	'jsonc',
	'kotlin',
	'lua',
	'markdown',
	'mermaid',
	'php',
	'powershell',
	'py',
	'python',
	'r',
	'ruby',
	'rust',
	'scala',
	'shell',
	'sql',
	'swift',
	'text',
	'ts',
	'tsx',
	'typescript',
	'vue',
	'xml',
	'yaml',
	'yml',
];

let highlighterPromise: Promise<Highlighter> | undefined;

const pendingLanguages = new Map<BundledLanguage, Promise<void>>();

function isBundledLanguage(language: string): language is BundledLanguage {
	return Object.hasOwn(bundledLanguages, language);
}

/**
 * Store the initialization promise, not only its eventual result.
 * Concurrent initial requests must share one highlighter.
 *
 * Failed initialization is not permanently cached.
 */
function getHighlighter(): Promise<Highlighter> {
	if (highlighterPromise) {
		return highlighterPromise;
	}

	const request = createHighlighter({
		themes: [THEME],
		langs: baseLanguages.filter(b => {
			return isBundledLanguage(b);
		}),
	});

	highlighterPromise = request;

	void request.catch(() => {
		if (highlighterPromise === request) {
			highlighterPromise = undefined;
		}
	});

	return request;
}

function isLoaded(highlighter: Highlighter, language: string): boolean {
	return highlighter.getLoadedLanguages().some(loaded => loaded === language);
}

function loadLanguage(highlighter: Highlighter, language: BundledLanguage): Promise<void> {
	if (isLoaded(highlighter, language)) {
		return Promise.resolve();
	}

	const existing = pendingLanguages.get(language);

	if (existing) {
		return existing;
	}

	const request = highlighter
		.loadLanguage(language)
		.then(() => undefined)
		.finally(() => {
			if (pendingLanguages.get(language) === request) {
				pendingLanguages.delete(language);
			}
		});

	pendingLanguages.set(language, request);

	return request;
}

async function highlight(request: HighlightRequest): Promise<string> {
	const highlighter = await getHighlighter();

	const language = request.lang;

	if (isBundledLanguage(language)) {
		await loadLanguage(highlighter, language);

		return highlighter.codeToHtml(request.code, {
			lang: language,
			theme: THEME,
		});
	}

	/*
	 * An already-loaded grammar can expose an alias which is not a
	 * separate bundled registration.
	 */
	if (isLoaded(highlighter, language)) {
		return highlighter.codeToHtml(request.code, {
			lang: language,
			theme: THEME,
		});
	}

	return highlighter.codeToHtml(request.code, {
		lang: 'text',
		theme: THEME,
	});
}

async function handleRequest(request: HighlightRequest): Promise<void> {
	let response: HighlightResponse;

	try {
		const html = await highlight(request);

		response = {
			id: request.id,
			html,
		};
	} catch (error: unknown) {
		response = {
			id: request.id,
			error: error instanceof Error ? error.message : String(error),
		};
	}

	postMessage(response, []);
}

self.onmessage = (event: MessageEvent<HighlightRequest>) => {
	void handleRequest(event.data);
};

/**
 * Worker construction is lazy. Once constructed, initialize the
 * highlighter immediately so explicit application prewarming works.
 */
function warmHighlighter(): void {
	void getHighlighter().catch((error: unknown) => {
		console.error('Markdown highlighter initialization failed.', error);
	});
}

warmHighlighter();
