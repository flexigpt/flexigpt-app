// This is ok as we use generic types for being explicit. TS may not need it, but it is better readability.
// oxlint-disable typescript/no-unnecessary-type-parameters
import type { JSONObject } from '@/appsdk/app/lib/jsonschema';

export function fromWails<T>(value: unknown): T {
	return value as T;
}

export function toWails<T>(value: unknown): T {
	return value as T;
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

// jsonTextFromWails accepts backend JSON text without parsing it.
// It is for a document that must pass through unchanged for download.
export function jsonTextFromWails(value: unknown, field: string): string {
	if (typeof value !== 'string') {
		throw new TypeError(`${field} returned a non-string JSON document.`);
	}

	return value;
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

/**
 * Reads raw backend JSON whose root value must be an object.
 *
 * Wails normally supplies this as a plain object. JSON text and Go []byte
 * fallback representations are decoded through jsonFromWails. Nested values
 * remain raw JSON values, so timestamp values remain strings.
 */
export function jsonObjectFromWails(value: unknown, field: string): JSONObject {
	const parsed = jsonFromWails(value, field);

	if (parsed === null || Array.isArray(parsed) || typeof parsed !== 'object') {
		throw new TypeError(`${field} must be a JSON object.`);
	}

	return parsed as JSONObject;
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
