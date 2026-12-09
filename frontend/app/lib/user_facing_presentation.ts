const INTERNAL_PRESENTATION_FIELDS = new Set([
	'id',
	'choiceid',
	'selectionid',
	'callid',
	'providercallid',
	'rootid',
	'artifactid',
	'definitiondigest',
	'digest',
	'artifactrevision',
	'expectedrevision',
	'expecteddigest',
	'provideridentity',
	'providerlocalid',
	'runtimeserverid',
	'appinstanceid',
	'viewid',
	'sessionid',
	'turnid',
	'operationid',
	'originoperationid',
	'selectedresultid',
	'attemptid',
	'waitid',
	'consumedbyoperationid',
	'resourceuri',
	'appresourceuri',
	'sessionapp',
	'executionid',
	'parentexecutionid',
	'rootexecutionid',
	'frameid',
	'parentframeid',
	'workitemid',
	'originworkitemid',
	'commandid',
	'toolcallid',
	'toolattemptid',
	'eventsequence',
	'turnsequence',
	'steppath',
	'declarationpath',
	'programpath',
]);

/**
 * These fields carry user/provider business content, not application routing
 * metadata. Their property names and string values retain their meaning.
 */
const CONTENT_PRESENTATION_FIELDS = new Set([
	'arguments',
	'userarguments',
	'userargschemainstance',
	'structuredcontent',
	'contents',
	'content',
	'inputschema',
	'outputschema',
	'userschema',
	'jsonschema',
	'schema',
	'output',
	'value',
	'text',
	'textitem',
	'imageitem',
	'fileitem',
]);

function normalizedField(key: string): string {
	return key.replaceAll(/[_-]/g, '').toLocaleLowerCase();
}

function normalizedLabel(value: string): string {
	return value.replaceAll(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getPrimaryUserFacingLabel(...candidates: Array<string | null | undefined>): string {
	for (const candidate of candidates) {
		const value = candidate?.trim();
		if (value) {
			return value;
		}
	}
	return 'Unnamed item';
}

export function getDistinctUserFacingLabel(primary: string, candidate: string | null | undefined): string | undefined {
	const value = candidate?.trim();
	return value && normalizedLabel(primary) !== normalizedLabel(value) ? value : undefined;
}

function visit(value: unknown, path: WeakSet<object>, depth: number, preserveContent: boolean): unknown {
	if (depth > 32) {
		return '[Nested value omitted]';
	}
	if (value === null || typeof value !== 'object') {
		return value;
	}
	if (path.has(value)) {
		return '[Circular]';
	}

	path.add(value);
	try {
		if (value instanceof Date) {
			return value.toISOString();
		}
		if (value instanceof Error) {
			return {
				name: value.name,
				message: value.message,
				...Object.fromEntries(
					Object.entries(value).map(([key, item]) => [key, visit(item, path, depth + 1, preserveContent)])
				),
			};
		}
		if (value instanceof Map) {
			return Object.fromEntries(
				[...value.entries()].map(([key, item]) => [String(key), visit(item, path, depth + 1, preserveContent)])
			);
		}
		if (value instanceof Set) {
			return [...value].map(item => visit(item, path, depth + 1, preserveContent));
		}
		if (Array.isArray(value)) {
			return value.map(item => visit(item, path, depth + 1, preserveContent));
		}
		if (!isRecord(value)) {
			return value;
		}

		return Object.fromEntries(
			Object.entries(value).flatMap(([key, item]) => {
				const field = normalizedField(key);
				if (!preserveContent && INTERNAL_PRESENTATION_FIELDS.has(field)) {
					return [];
				}
				return [[key, visit(item, path, depth + 1, preserveContent || CONTENT_PRESENTATION_FIELDS.has(field))]];
			})
		);
	} finally {
		path.delete(value);
	}
}

export function redactInternalPresentationFields(value: unknown): unknown {
	return visit(value, new WeakSet<object>(), 0, false);
}
