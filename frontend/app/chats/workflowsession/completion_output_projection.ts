import { buildJSONOrTextCodeBlock } from '@/appsdk/app/lib/jsonschema_utils';

import { redactInternalPresentationFields } from '@/chats/lib/user_facing_presentation';

export function getDebugDetailsMarkdown(
	debugObj?: unknown,
	errorObj?: unknown,
	debugDetailsError?: string
): string | undefined {
	const parts: string[] = [];

	const pushDetailsBlock = (title: string, value: unknown) => {
		const block = buildJSONOrTextCodeBlock(redactInternalPresentationFields(value)) ?? undefined;
		if (!block) {
			return;
		}
		parts.push(title, block);
	};

	// 1. Error object should always be first, if present
	if (errorObj !== undefined && errorObj !== null) {
		pushDetailsBlock('### Error', errorObj);
	}

	// A debugger serialization/transport failure is distinct from a provider
	// completion failure. Show it explicitly instead of silently hiding the
	// fact that the caller requested debug information.
	if (typeof debugDetailsError === 'string' && debugDetailsError.trim()) {
		pushDetailsBlock('### Debug details unavailable', { message: debugDetailsError.trim() });
	}

	// 2. Handle debug details
	if (debugObj !== undefined && debugObj !== null) {
		const isMap = debugObj instanceof Map;
		const isObjectLike = typeof debugObj === 'object' && !isMap;

		const record: Record<string, unknown> | undefined = isObjectLike
			? (debugObj as Record<string, unknown>)
			: undefined;

		const hasKey = (key: string): boolean => {
			if (isMap) {
				return (debugObj as Map<string, unknown>).has(key);
			}
			if (record) {
				return key in record;
			}
			return false;
		};

		const getValue = (key: string): unknown => {
			if (isMap) {
				return (debugObj as Map<string, unknown>).get(key);
			}
			if (record) {
				return record[key];
			}
			return undefined;
		};

		const hasRequest = hasKey('requestDetails');
		const hasResponse = hasKey('responseDetails');
		const hasProvider = hasKey('providerResponse');
		const hasErrorDetails = hasKey('errorDetails');

		const hasStructuredKeys = hasRequest || hasResponse || hasProvider || hasErrorDetails;

		if (hasStructuredKeys) {
			// Order: error details (from debug) → request → response → provider
			if (hasErrorDetails) {
				pushDetailsBlock('### Error details', getValue('errorDetails'));
			}

			if (hasRequest) {
				pushDetailsBlock('### Request debug details', getValue('requestDetails'));
			}

			if (hasResponse) {
				pushDetailsBlock('### Response debug details', getValue('responseDetails'));
			}

			if (hasProvider) {
				pushDetailsBlock('### Provider response debug details', getValue('providerResponse'));
			}
		} else {
			// No special keys: fallback to original behavior (one block)
			pushDetailsBlock('### Debug details', debugObj);
		}
	}

	if (parts.length === 0) {
		return undefined;
	}

	return parts.join('\n\n');
}
