/**
 * Decodes backend-owned opaque JSON for frontend presentation. Command
 * admission, validation, and persistence remain backend-owned.
 */
export function decodeWorkflowSessionOpaqueJSON(value: unknown): unknown {
	if (value === null || value === undefined) {
		return undefined;
	}

	if (typeof value === 'string') {
		try {
			return JSON.parse(value);
		} catch {
			return undefined;
		}
	}

	if (Array.isArray(value) && value.every(item => typeof item === 'number')) {
		try {
			return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value)));
		} catch {
			return undefined;
		}
	}

	return typeof value === 'object' ? value : undefined;
}
