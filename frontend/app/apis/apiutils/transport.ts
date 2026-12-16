// This is ok as we use generic types for being explicit. TS may not need it, but it is better readability.
// oxlint-disable typescript/no-unnecessary-type-parameters
import type { JSONObject } from '@/appsdk/jsonschema/json';

const DEFAULT_MAX_PAGES = 1_000;

export function fromWails<T>(value: unknown): T {
	return value as T;
}

export function toWails<T>(value: unknown): T {
	return value as T;
}

export async function collectAllPages<T>(
	fetchPage: (pageToken: string | undefined) => Promise<{ items: T[]; nextPageToken?: string }>,
	maxPages = DEFAULT_MAX_PAGES
): Promise<T[]> {
	if (!Number.isInteger(maxPages) || maxPages <= 0) {
		throw new RangeError('maxPages must be a positive integer.');
	}

	const items: T[] = [];
	const seenTokens = new Set<string>();
	let pageToken: string | undefined;

	for (let page = 0; page < maxPages; page += 1) {
		const result = await fetchPage(pageToken);
		items.push(...result.items);

		const nextPageToken = result.nextPageToken;
		if (!nextPageToken) {
			return items;
		}

		if (seenTokens.has(nextPageToken)) {
			throw new Error('Pagination response repeated a page token.');
		}

		seenTokens.add(nextPageToken);
		pageToken = nextPageToken;
	}

	throw new Error(`Pagination exceeded the ${maxPages}-page safety limit.`);
}

function isByte(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255;
}

const WAILS_ENUM_ZERO_VALUE = '';
const WAILS_ENUM_ZERO_MEMBER = '$zero';

function wailsEnumZeroError(field: string): Error {
	return new Error(
		`Invalid ${field}: Go enum zero value is not allowed. ` +
			`Wails generates this value as ${JSON.stringify(WAILS_ENUM_ZERO_MEMBER)}.`
	);
}

export function goBytesToWails(value: readonly number[], field: string): string {
	const bytes = new Uint8Array(value.length);

	for (let index = 0; index < value.length; index += 1) {
		const byte = value[index];

		if (!isByte(byte)) {
			throw new TypeError(`${field}[${index}] must be a byte.`);
		}

		bytes[index] = byte;
	}

	if (typeof globalThis.btoa !== 'function') {
		throw new TypeError(`Base64 encoding is unavailable while serializing ${field}.`);
	}

	let binary = '';
	const chunkSize = 0x8000;

	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
	}

	return globalThis.btoa(binary);
}

export function goBytesFromWails(value: unknown, field: string): number[] | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	if (typeof value !== 'string' || typeof globalThis.atob !== 'function') {
		throw new TypeError(`${field} returned an invalid Go []byte value.`);
	}

	try {
		return Array.from(globalThis.atob(value), character => character.charCodeAt(0));
	} catch {
		throw new TypeError(`${field} returned invalid base64 data.`);
	}
}

export function enumFromWails<T extends string>(
	value: unknown,
	enumValues: Readonly<Record<string, T>>,
	field: string
): T {
	if (value === WAILS_ENUM_ZERO_VALUE || value === WAILS_ENUM_ZERO_MEMBER) {
		throw wailsEnumZeroError(field);
	}

	const allowed = Object.values(enumValues).filter(candidate => candidate !== WAILS_ENUM_ZERO_VALUE) as T[];

	if (typeof value !== 'string' || !allowed.includes(value as T)) {
		throw new Error(`Invalid ${field}: ${String(value)}`);
	}

	return value as T;
}

export function enumToWails<TFrontend extends string, TWails extends string = TFrontend>(
	value: unknown,
	enumValues: Readonly<Record<string, TFrontend>>,
	field: string
): TWails {
	return toWails<TWails>(enumFromWails(value, enumValues, field));
}

export function jsonFromWails(value: unknown, field: string): unknown {
	if (typeof value === 'string') {
		try {
			return JSON.parse(value);
		} catch {
			throw new TypeError(`${field} returned invalid JSON.`);
		}
	}

	if (value instanceof Uint8Array) {
		return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(value));
	}

	if (Array.isArray(value) && value.every(item => isByte(item))) {
		return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value)));
	}

	return value;
}

export function jsonSchemaFromWails(value: unknown, field: string): JSONObject | boolean {
	const parsed = jsonFromWails(value, field);

	if (typeof parsed === 'boolean') {
		return parsed;
	}

	if (parsed === null || Array.isArray(parsed) || typeof parsed !== 'object') {
		throw new Error(`${field} must be a JSON object or boolean schema.`);
	}

	return parsed as JSONObject;
}
