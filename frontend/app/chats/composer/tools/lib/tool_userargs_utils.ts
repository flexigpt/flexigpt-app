import type { ToolJSONSchema } from '@/appsdk/tools/tool';
import type { UIToolUserArgsStatus } from '@/appsdk/uispec/ui_tool';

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
