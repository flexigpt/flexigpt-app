/**
 * Decodes backend-owned opaque JSON for frontend presentation. Command
 * admission, validation, and persistence remain backend-owned.
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export function decodeWorkflowSessionOpaqueJSON<T>(value: unknown): T | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	if (typeof value === 'string') {
		try {
			return JSON.parse(value) as T;
		} catch {
			return undefined;
		}
	}

	if (Array.isArray(value) && value.every(item => typeof item === 'number')) {
		try {
			return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value))) as T;
		} catch {
			return undefined;
		}
	}

	return typeof value === 'object' ? (value as T) : undefined;
}
