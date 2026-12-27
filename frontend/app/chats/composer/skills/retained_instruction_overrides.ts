import type { InstructionOverride } from '@/appsdk/spec/sessions/base';
import { SessionCollectionOverrideMode } from '@/appsdk/spec/sessions/base_core';

export function retainInstructionOverrides(
	overrides: readonly InstructionOverride[],
	deselectedKeys: ReadonlySet<string>
): InstructionOverride[] {
	return overrides
		.filter(override => {
			const positive =
				override.mode === SessionCollectionOverrideMode.Add || override.mode === SessionCollectionOverrideMode.Replace;
			return !positive || override.value === undefined || !deselectedKeys.has(override.key);
		})
		.map(override => structuredClone(override));
}
