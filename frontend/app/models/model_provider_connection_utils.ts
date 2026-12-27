import type { ModelAuthentication, ModelConnection } from '@/appsdk/models/spec/model';
import {
	containsHTTPControlCharacters,
	normalizeHTTPOrigin,
	parseHTTPHeaderPatch,
	validateHTTPHeaderName,
} from '@/appsdk/app/lib/http_input_utils';
import { parseOptionalJSONObject } from '@/appsdk/app/lib/jsonschema_utils';
import { ModelAuthenticationMode } from '@/appsdk/models/spec/model';

export function parseProviderConnection(value: string): ModelConnection {
	const connection = parseOptionalJSONObject(value, 'Connection');
	if (!connection || typeof connection.origin !== 'string') {
		throw new Error('Connection must include an origin.');
	}

	const { normalized, error } = normalizeHTTPOrigin(connection.origin, 'Connection origin');
	if (!normalized || error) {
		throw new Error(error ?? 'Connection origin must be valid.');
	}

	const rawPath = connection.path;
	if (rawPath !== undefined && typeof rawPath !== 'string') {
		throw new Error('Connection path must be a string.');
	}

	const path = rawPath?.trim();
	if (path && (!path.startsWith('/') || containsHTTPControlCharacters(path))) {
		throw new Error('Connection path must start with "/" and must not contain control characters.');
	}

	const headers =
		connection.headers === undefined
			? undefined
			: parseHTTPHeaderPatch(connection.headers, 'Connection headers', { rejectSensitive: true });
	const { origin: _origin, path: _path, headers: _headers, ...rest } = connection;

	return {
		...rest,
		origin: normalized,
		...(path ? { path } : {}),
		...(headers ? { headers } : {}),
	};
}

export function parseProviderAuthentication(value: string): ModelAuthentication {
	const authentication = parseOptionalJSONObject(value, 'Authentication');
	if (!authentication || typeof authentication.mode !== 'string') {
		throw new Error('Authentication must include a mode.');
	}

	const mode = Object.values(ModelAuthenticationMode).find(candidate => candidate === authentication.mode);
	if (mode === undefined) {
		throw new Error('Authentication mode is invalid.');
	}

	const headerName = typeof authentication.headerName === 'string' ? authentication.headerName.trim() : undefined;
	if (headerName) {
		const headerError = validateHTTPHeaderName(headerName, 'Authentication header name');
		if (headerError) {
			throw new Error(headerError);
		}
	}

	if (mode === ModelAuthenticationMode.APIKeyHeader && !headerName) {
		throw new Error('API-key header authentication requires a headerName.');
	}

	const prefix = typeof authentication.prefix === 'string' ? authentication.prefix : undefined;
	if (prefix !== undefined && containsHTTPControlCharacters(prefix)) {
		throw new Error('Authentication prefix must not contain CR, LF, or NUL.');
	}
	const { mode: _mode, headerName: _headerName, prefix: _prefix, ...rest } = authentication;

	return {
		...rest,
		mode,
		...(headerName ? { headerName } : {}),
		...(prefix === undefined ? {} : { prefix }),
	};
}
