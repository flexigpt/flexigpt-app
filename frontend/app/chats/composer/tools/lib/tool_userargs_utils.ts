import type { UIToolUserArgsStatus } from '@/spec/session/ui_tool';

import type { ToolJSONSchema } from '@/appsdk/tools/tool';

export function computeToolUserArgsStatus(
	schema: ToolJSONSchema | undefined,
	rawInstance?: string | null
): UIToolUserArgsStatus {
	const base: UIToolUserArgsStatus = {
		hasSchema: schema !== undefined,
		requiredKeys: [],
		missingRequired: [],
		isInstancePresent: Boolean(rawInstance?.trim()),
		isInstanceJSONValid: false,
		isSatisfied: true,
	};

	if (schema === undefined) {
		return { ...base, hasSchema: false };
	}

	if (!base.isInstancePresent) {
		return base;
	}

	try {
		JSON.parse(rawInstance ?? '');
		return {
			...base,
			isInstanceJSONValid: true,
		};
	} catch {
		return {
			...base,
			isSatisfied: false,
		};
	}
}
