import { useEffect, useState } from 'react';

import type {
	HighlightRequest,
	HighlightResponse,
} from '@/appsdk/app/components/markdown/features/highlight/highlight_protocol';

const HIGHLIGHT_CACHE_MAX_ENTRIES = 128;
const HIGHLIGHT_CACHE_MAX_CHARS = 8 * 1024 * 1024;
const MAX_HIGHLIGHT_SOURCE_CHARACTERS = 256 * 1024;
const MAX_HIGHLIGHT_LINE_CHARACTERS = 32 * 1024;

interface PendingHighlight {
	resolve: (html: string) => void;
	reject: (error: unknown) => void;
}

interface HighlightResult {
	key: string;
	html: string;
}

let worker: Worker | undefined;
let sequence = 0;
let cacheCharacters = 0;

const cache = new Map<string, string>();

const inFlight = new Map<string, Promise<string>>();

const pending = new Map<number, PendingHighlight>();

function normalizeLanguage(language: string): string {
	return language.trim().toLowerCase() || 'text';
}

function withinHighlightBudget(value: string): boolean {
	if (value.length > MAX_HIGHLIGHT_SOURCE_CHARACTERS) {
		return false;
	}

	let previous = -1;

	for (let index = 0; index < value.length; index += 1) {
		if (value.charCodeAt(index) === 10) {
			previous = index;
			continue;
		}

		if (index - previous > MAX_HIGHLIGHT_LINE_CHARACTERS) {
			return false;
		}
	}

	return true;
}

function getKey(code: string, language: string): string {
	return `${language}\u0000${code}`;
}

function cacheResult(key: string, html: string): void {
	const previous = cache.get(key);

	if (previous !== undefined) {
		cache.delete(key);
		cacheCharacters -= key.length + previous.length;
	}

	const characters = key.length + html.length;

	/*
	 * An oversized result can still be displayed. It must not evict
	 * the complete cache merely because it cannot itself be retained.
	 */
	if (characters > HIGHLIGHT_CACHE_MAX_CHARS) {
		return;
	}

	cache.set(key, html);
	cacheCharacters += characters;

	while (cache.size > HIGHLIGHT_CACHE_MAX_ENTRIES || cacheCharacters > HIGHLIGHT_CACHE_MAX_CHARS) {
		const oldest = cache.entries().next();

		if (oldest.done) {
			break;
		}

		const [oldKey, oldHtml] = oldest.value;

		cache.delete(oldKey);
		cacheCharacters -= oldKey.length + oldHtml.length;
	}
}

function failWorker(failedWorker: Worker, error: unknown): void {
	/*
	 * A delayed error from a terminated worker must not invalidate a
	 * newer worker or reject its pending requests.
	 */
	if (worker !== failedWorker) {
		return;
	}

	worker = undefined;

	failedWorker.onmessage = null;
	failedWorker.onerror = null;
	failedWorker.onmessageerror = null;

	failedWorker.terminate();

	for (const request of pending.values()) {
		request.reject(error);
	}

	pending.clear();
	inFlight.clear();
}

/**
 * Create the worker on demand.
 *
 * Applications can call this explicitly to prewarm Shiki. Ordinary
 * Markdown consumers do not need to manage the worker.
 */
export function ensureWorker(): Worker {
	if (worker) {
		return worker;
	}

	const next = new Worker(new URL('./highlight_worker.ts', import.meta.url), { type: 'module' });

	next.onmessage = (event: MessageEvent<HighlightResponse>) => {
		if (worker !== next) {
			return;
		}

		const response = event.data;

		const request = pending.get(response.id);

		if (!request) {
			return;
		}

		pending.delete(response.id);

		if ('error' in response) {
			request.reject(new Error(response.error));
			return;
		}

		request.resolve(response.html);
	};

	next.onerror = event => {
		failWorker(next, new Error(event.message || 'Markdown highlighting worker failed.'));
	};

	next.onmessageerror = () => {
		failWorker(next, new Error('Markdown highlighting response could not be decoded.'));
	};

	worker = next;

	return next;
}

function requestHighlight(code: string, language: string): Promise<string> {
	return new Promise<string>((resolve, reject) => {
		/*
		 * Worker construction can throw synchronously, for example
		 * when workers are unavailable in a restricted environment.
		 */
		const current = ensureWorker();

		const id = ++sequence;

		const message: HighlightRequest = {
			id,
			code,
			lang: language,
		};

		pending.set(id, {
			resolve,
			reject,
		});

		try {
			current.postMessage(message, []);
		} catch (error: unknown) {
			pending.delete(id);
			reject(error);
		}
	});
}

/**
 * Promise-based API for consumers which need highlighted source
 * independently of the React component.
 */
function highlightCode(code: string, language: string): Promise<string> {
	if (!code.trim()) {
		return Promise.resolve('');
	}

	const normalizedLanguage = normalizeLanguage(language);

	const key = getKey(code, normalizedLanguage);

	const cached = cache.get(key);

	if (cached !== undefined) {
		cache.delete(key);
		cache.set(key, cached);
		return Promise.resolve(cached);
	}

	const existing = inFlight.get(key);

	if (existing) {
		return existing;
	}

	const request = requestHighlight(code, normalizedLanguage)
		.then(html => {
			/*
			 * A disposed worker must not repopulate a cleared cache.
			 */
			if (inFlight.get(key) === request) {
				cacheResult(key, html);
			}

			return html;
		})
		.finally(() => {
			if (inFlight.get(key) === request) {
				inFlight.delete(key);
			}
		});

	inFlight.set(key, request);

	return request;
}

/**
 * Release completed highlighting results without interrupting active
 * requests.
 */
function clearHighlightCache(): void {
	cache.clear();
	cacheCharacters = 0;
}

/**
 * Application shutdown or explicit resource disposal.
 *
 * Normal document unmounts must not terminate the shared worker.
 */
/** @public */
export function disposeHighlightWorker(): void {
	const current = worker;

	if (current) {
		failWorker(current, new Error('Markdown highlighting worker was disposed.'));
	}

	clearHighlightCache();
}

/**
 * null means highlighting is disabled or still pending.
 * An empty string means plain source presentation is appropriate.
 */
export function useHighlight(code: string, language: string, enabled = true): string | null {
	const normalizedLanguage = normalizeLanguage(language);

	const eligible = enabled && withinHighlightBudget(code);
	const key = eligible ? getKey(code, normalizedLanguage) : '';

	const [result, setResult] = useState<HighlightResult | null>(null);
	const cached = eligible ? cache.get(key) : undefined;
	const current = result?.key === key ? result.html : undefined;

	useEffect(() => {
		if (!eligible || !code.trim()) {
			return;
		}

		if (current !== undefined || cached !== undefined) {
			return;
		}

		let active = true;

		void highlightCode(code, normalizedLanguage)
			.then(html => {
				if (active) {
					setResult({
						key,
						html,
					});
				}
			})
			.catch((error: unknown) => {
				if (!active) {
					return;
				}

				console.error('Markdown highlighting failed.', error);

				setResult({
					key,
					html: '',
				});
			});

		return () => {
			active = false;
		};
	}, [cached, code, current, eligible, key, normalizedLanguage]);

	if (!code.trim()) {
		return '';
	}

	if (!eligible) {
		return null;
	}

	return current ?? cached ?? null;
}
