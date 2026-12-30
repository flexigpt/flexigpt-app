import { getRequiredFromJSONSchema } from '@/appsdk/app/lib/jsonschema_utils';

import type { ToolJSONSchema } from '@/appsdk/tools/spec/tool';
import type { UIToolUserArgsStatus } from '@/appsdk/tools/spec/ui_tool';

export function computeToolUserArgsStatus(
	schema: ToolJSONSchema | undefined,
	rawInstance?: string | null
): UIToolUserArgsStatus {
	const requiredKeys = typeof schema === 'object' ? (getRequiredFromJSONSchema(schema) ?? []) : [];
	const base: UIToolUserArgsStatus = {
		hasSchema: schema !== undefined,
		requiredKeys,
		missingRequired: [],
		isInstancePresent: Boolean(rawInstance?.trim()),
		isInstanceJSONValid: false,
		isSatisfied: true,
	};

	if (schema === undefined) {
		return { ...base, hasSchema: false };
	}

	if (!base.isInstancePresent) {
		return { ...base, missingRequired: requiredKeys, isSatisfied: requiredKeys.length === 0 };
	}

	try {
		const value: unknown = JSON.parse(rawInstance ?? '');
		const object = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
		const missingRequired = requiredKeys.filter(key => !object || !Object.hasOwn(object, key));
		const requiresObject = typeof schema === 'object' && schema['type'] === 'object';
		return {
			...base,
			missingRequired,
			isInstanceJSONValid: true,
			isSatisfied: schema !== false && (!requiresObject || object !== undefined) && missingRequired.length === 0,
		};
	} catch {
		return {
			...base,
			isSatisfied: false,
		};
	}
}
