import { isRecord, omitManyKeys } from '@/appsdk/app/lib/obj_utils';

export const MessageEnterValidURL = 'Please enter a valid URL, for example: https://example.com';

const isValidIPv4 = (hostname: string): boolean => {
	// Basic IPv4: 4 dot-separated decimal octets, each 0–255
	if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
		return false;
	}

	return hostname.split('.').every(part => {
		const n = Number(part);
		return n >= 0 && n <= 255;
	});
};

const isValidDomainName = (hostname: string): boolean => {
	// Disallow trailing dot: "example.com."
	if (hostname.endsWith('.')) {
		return false;
	}

	const labels = hostname.split('.');

	// Require at least two labels: "example.com"
	if (labels.length < 2) {
		return false;
	}

	// Max total length per RFC
	if (hostname.length > 253) {
		return false;
	}

	for (const label of labels) {
		// Reject empty labels → catches "..", leading ".", trailing "."
		if (label.length === 0) {
			return false;
		}

		// Allowed chars: A-Z, a-z, 0-9, hyphen (punycode: xn--... is fine)
		if (!/^[a-zA-Z0-9-]+$/.test(label)) {
			return false;
		}

		// Cannot start/end with hyphen
		if (label.startsWith('-') || label.endsWith('-')) {
			return false;
		}

		// Per RFC 1035: label length 1–63
		if (label.length > 63) {
			return false;
		}
	}

	return true;
};

const normalizeUrl = (value: string): string | null => {
	const raw = value.trim();
	if (!raw) {
		return null;
	}

	if (/\s/.test(raw)) {
		throw new Error('Only one URL is allowed at a time.');
	}

	// If user didn't specify a scheme, default to https
	const hasAnyScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw);
	const candidate = hasAnyScheme ? raw : `https://${raw}`;

	let parsed: URL;
	try {
		parsed = new URL(candidate);
	} catch {
		throw new Error(MessageEnterValidURL);
	}

	// Only allow HTTP / HTTPS
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new Error('Only HTTP and HTTPS URLs are supported.');
	}

	const hostname = parsed.hostname;
	if (!hostname) {
		throw new Error(MessageEnterValidURL);
	}

	// Optional: validate port (if present)
	if (parsed.port) {
		const portNum = Number(parsed.port);
		if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
			throw new Error('Please enter a valid port number (1–65535).');
		}
	}

	const lowerHost = hostname.toLowerCase();
	const isLocalhost = lowerHost === 'localhost';
	const isIPv4 = isValidIPv4(hostname);

	// For http/https, if URL gave us a colon in hostname, it's an IPv6 literal.
	// (Port is not part of `hostname`.)
	const isIPv6 = hostname.includes(':');

	const isDomain = isValidDomainName(hostname);

	// Accept only: localhost, IPv4, IPv6 literal, or well-formed domain
	if (!isLocalhost && !isIPv4 && !isIPv6 && !isDomain) {
		throw new Error('Please enter a full domain (for example, example.com).');
	}

	// At this point the URL is syntactically valid, scheme is http/https,
	// hostname is acceptable, and optional port is sane.
	return parsed.href;
};

interface UrlValidationResult {
	normalized: string | null;
	error: string | null;
}

interface ValidateUrlOptions {
	/**
	 * If true, an empty/whitespace-only value is treated as an error.
	 * Default: false (empty is allowed, no error).
	 */
	required?: boolean;

	/**
	 * Optional custom message when required and value is empty.
	 */
	requiredMessage?: string;
}

export const validateUrlForInput = (
	value: string,
	input?: HTMLInputElement | null,
	options?: ValidateUrlOptions
): UrlValidationResult => {
	const trimmed = value.trim();

	// Handle empty value
	if (!trimmed) {
		if (options?.required) {
			return {
				normalized: null,
				error: options.requiredMessage ?? 'Please enter a URL.',
			};
		}
		// Not required → no error, no normalized value
		return { normalized: null, error: null };
	}

	// For explicit http(s) URLs, let the browser validate first.
	if (/^https?:\/\//i.test(trimmed) && input && !input.validity.valid) {
		return {
			normalized: null,
			error: MessageEnterValidURL,
		};
	}

	try {
		const normalized = normalizeUrl(trimmed);
		return { normalized, error: null };
	} catch (err) {
		return {
			normalized: null,
			error: (err as Error).message,
		};
	}
};

export type FieldErrorState<FormState> = {
	[K in keyof FormState]?: string;
};

export function createUrlFieldChangeHandler<FormState>(
	fieldName: Extract<keyof FormState, string>,
	setFormData: React.Dispatch<React.SetStateAction<FormState>>,
	setErrors: React.Dispatch<React.SetStateAction<FieldErrorState<FormState>>>,
	options?: ValidateUrlOptions
) {
	return (e: React.ChangeEvent<HTMLInputElement>) => {
		const value = e.target.value;

		setFormData(prev => ({
			...prev,
			[fieldName]: value as FormState[keyof FormState],
		}));

		setErrors(prev => {
			const { error } = validateUrlForInput(value, e.target, options);
			if (error) {
				return { ...prev, [fieldName]: error };
			}

			return omitManyKeys(prev, [fieldName]) as FieldErrorState<FormState>;
		});
	};
}

const HTTP_HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const HTTP_HEADER_CONTROL_CHAR_RE = /[\r\n\u0000]/;

export interface HTTPHeaderPatch {
	set?: Record<string, string>;
	remove?: string[];
}

interface ParseHTTPHeaderPatchOptions {
	rejectSensitive?: boolean;
}

export function containsHTTPControlCharacters(value: string): boolean {
	return HTTP_HEADER_CONTROL_CHAR_RE.test(value);
}

function isIPv4LoopbackHost(host: string): boolean {
	const parts = host.split('.').map(Number);

	return (
		parts.length === 4 && parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255) && parts[0] === 127
	);
}

function isLoopbackHTTPHost(host: string): boolean {
	const normalized = host.trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '');

	if (!normalized) {
		return false;
	}

	return (
		normalized === 'localhost' ||
		normalized === '::1' ||
		normalized === '0:0:0:0:0:0:0:1' ||
		isIPv4LoopbackHost(normalized)
	);
}

/**
 * Applies the transport security policy used by remotely invoked HTTP tools
 * and MCP Streamable HTTP servers.
 *
 * Plain HTTP is intentionally limited to loopback development endpoints.
 * URL userinfo is rejected because it is easy to leak in logs, exports, and
 * view-only configuration surfaces.
 */
export function validateHTTPURLSecurity(raw: string, fieldLabel = 'URL'): string | undefined {
	try {
		const url = new URL(raw);

		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			return `${fieldLabel} must use http or https.`;
		}

		if (!url.hostname) {
			return `${fieldLabel} must include a host.`;
		}

		if (url.username || url.password) {
			return `${fieldLabel} must not include embedded credentials. Store credentials in the configured secret fields instead.`;
		}

		if (url.protocol === 'http:' && !isLoopbackHTTPHost(url.hostname)) {
			return `${fieldLabel} must use https for remote hosts. Plain HTTP is allowed only for localhost or loopback addresses.`;
		}

		if (url.hash) {
			return `${fieldLabel} must not include a fragment.`;
		}

		return undefined;
	} catch {
		return `${fieldLabel} must be valid.`;
	}
}

/**
 * Normalizes an origin-like user input while applying the same transport
 * policy used for remote HTTP integrations.
 *
 * Model provider `connection.origin` is an origin, not a full endpoint URL.
 * Paths belong in `connection.path`.
 */
export function normalizeHTTPOrigin(
	raw: string,
	fieldLabel = 'Connection origin'
): { normalized?: string; error?: string } {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { error: `${fieldLabel} is required.` };
	}

	const candidate = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
	const securityError = validateHTTPURLSecurity(candidate, fieldLabel);
	if (securityError) {
		return { error: securityError };
	}

	try {
		const parsed = new URL(candidate);
		if (parsed.pathname !== '/' || parsed.search) {
			return {
				error: `${fieldLabel} must not include a path or query. Put the endpoint path in Connection.path.`,
			};
		}

		return { normalized: parsed.origin };
	} catch {
		return { error: `${fieldLabel} must be valid.` };
	}
}

export function validateHTTPHeaderName(name: string, fieldLabel = 'Header name'): string | undefined {
	const normalized = name.trim();
	if (!normalized) {
		return `${fieldLabel} is required.`;
	}
	return HTTP_HEADER_NAME_RE.test(normalized) ? undefined : `${fieldLabel} contains invalid characters.`;
}

const SENSITIVE_HEADER_NAMES = new Set([
	'authorization',
	'proxy-authorization',
	'cookie',
	'set-cookie',
	'x-api-key',
	'api-key',
	'x-auth-token',
]);

function parseJSONObject(raw: string, label: string): Record<string, unknown> {
	const value = raw.trim();
	if (!value) {
		return {};
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(value);
	} catch {
		throw new Error(`${label} must be valid JSON.`);
	}

	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error(`${label} must be a JSON object.`);
	}

	return parsed as Record<string, unknown>;
}

function parseStringRecordJSON(raw: string, label: string): Record<string, string> {
	const parsed = parseJSONObject(raw, label);
	const result: Record<string, string> = {};

	for (const [key, value] of Object.entries(parsed)) {
		const normalizedKey = key.trim();
		if (!normalizedKey) {
			throw new Error(`${label} keys must not be empty.`);
		}
		if (typeof value !== 'string') {
			throw new TypeError(`${label} value for "${key}" must be a string.`);
		}

		result[normalizedKey] = value;
	}

	return result;
}

export function parseHTTPHeadersJSON(raw: string, label = 'Headers'): Record<string, string> {
	const headers = parseStringRecordJSON(raw, label);
	const seenHeaderNames = new Set<string>();

	for (const [name, value] of Object.entries(headers)) {
		const headerNameError = validateHTTPHeaderName(name, `${label} header name "${name}"`);
		if (headerNameError) {
			throw new Error(headerNameError);
		}

		const normalizedName = name.toLowerCase();
		if (seenHeaderNames.has(normalizedName)) {
			throw new Error(`${label} contains duplicate header name: "${name}".`);
		}
		seenHeaderNames.add(normalizedName);

		if (containsHTTPControlCharacters(value)) {
			throw new Error(`${label} value for "${name}" must not contain CR, LF, or NUL.`);
		}
	}

	return headers;
}

function isSensitiveHTTPHeaderName(name: string): boolean {
	const normalized = name.trim().toLowerCase();

	if (SENSITIVE_HEADER_NAMES.has(normalized)) {
		return true;
	}

	return /(?:^|[-_])(api[-_]?key|auth|authorization|cookie|secret|token)(?:$|[-_])/i.test(normalized);
}

const normalize = (headers: Record<string, string> | undefined) =>
	Object.fromEntries(
		Object.entries(headers ?? {})
			.map(([name, value]) => [name.trim().toLowerCase(), value] as const)
			.toSorted(([leftName], [rightName]) => leftName.localeCompare(rightName))
	);

export function httpHeadersEqual(
	left: Record<string, string> | undefined,
	right: Record<string, string> | undefined
): boolean {
	return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

export function parseHTTPHeaderPatch(
	value: unknown,
	label = 'Headers',
	options: ParseHTTPHeaderPatchOptions = {}
): HTTPHeaderPatch {
	if (!isRecord(value)) {
		throw new Error(`${label} must be a JSON object.`);
	}

	for (const key of Object.keys(value)) {
		if (key !== 'set' && key !== 'remove') {
			throw new Error(`${label} only supports "set" and "remove".`);
		}
	}

	const result: HTTPHeaderPatch = {};
	const seenNames = new Set<string>();

	if (value.set !== undefined) {
		if (!isRecord(value.set)) {
			throw new Error(`${label}.set must be a JSON object of string values.`);
		}

		const set: Record<string, string> = {};
		for (const [name, headerValue] of Object.entries(value.set)) {
			const headerError = validateHTTPHeaderName(name, `${label} header "${name}"`);
			if (headerError) {
				throw new Error(headerError);
			}
			if (typeof headerValue !== 'string') {
				throw new TypeError(`${label} value for "${name}" must be a string.`);
			}
			if (containsHTTPControlCharacters(headerValue)) {
				throw new Error(`${label} value for "${name}" must not contain CR, LF, or NUL.`);
			}
			if (options.rejectSensitive && isSensitiveHTTPHeaderName(name)) {
				throw new Error(
					`${label} header "${name}" is sensitive. Store credentials in the provider credential control instead.`
				);
			}

			const normalizedName = name.trim().toLowerCase();
			if (seenNames.has(normalizedName)) {
				throw new Error(`${label} contains duplicate header "${name}".`);
			}

			seenNames.add(normalizedName);
			set[name.trim()] = headerValue;
		}

		result.set = set;
	}

	if (value.remove !== undefined) {
		if (!Array.isArray(value.remove) || !value.remove.every(name => typeof name === 'string')) {
			throw new Error(`${label}.remove must be an array of header names.`);
		}

		const remove: string[] = [];
		for (const name of value.remove) {
			const headerError = validateHTTPHeaderName(name, `${label} header "${name}"`);
			if (headerError) {
				throw new Error(headerError);
			}

			const normalizedName = name.trim().toLowerCase();
			if (seenNames.has(normalizedName)) {
				throw new Error(`${label} must not set and remove "${name}" in the same patch.`);
			}

			seenNames.add(normalizedName);
			remove.push(name.trim());
		}

		result.remove = remove;
	}

	return result;
}

export function omitSensitiveHTTPHeaders(headers?: Record<string, string>): Record<string, string> | undefined {
	if (!headers || Object.keys(headers).length === 0) {
		return undefined;
	}

	const safeHeaders = Object.fromEntries(Object.entries(headers).filter(([name]) => !isSensitiveHTTPHeaderName(name)));

	return Object.keys(safeHeaders).length > 0 ? safeHeaders : undefined;
}
