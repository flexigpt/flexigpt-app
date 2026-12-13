import type { ActiveSkillOverride, ArtifactOverride, ToolOverride } from '@/spec/session/base';
import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type { MCPServerOverride, MCPServerSelection } from '@/spec/session/base_mcp';
import { SessionActivityOverrideMode, SessionCollectionOverrideMode } from '@/spec/session/base_core';

/**
 * These helpers project explicitly stored Session intent for frontend restore
 * controls. They do not resolve Artifacts or determine executable behavior.
 * BaseSession and WorkflowSession remain the authorities for those decisions.
 */
export function sessionArtifactSelectionsFromOverrides(
	overrides: readonly ArtifactOverride[] | undefined
): SessionArtifactSelection[] {
	const byKey = new Map<string, SessionArtifactSelection>();
	const order: string[] = [];
	let replacementStarted = false;

	const put = (key: string, selection: SessionArtifactSelection) => {
		if (!byKey.has(key)) {
			order.push(key);
		}
		byKey.set(key, selection);
	};

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				break;

			case SessionCollectionOverrideMode.Remove:
				byKey.delete(override.key);
				break;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				if (override.value) {
					put(override.key, override.value);
				}
				break;

			case SessionCollectionOverrideMode.Add:
				if (override.value) {
					put(override.key, override.value);
				}
				break;
		}
	}

	return order.flatMap(key => {
		const selection = byKey.get(key);
		return selection ? [selection] : [];
	});
}

export function sessionActiveSkillSelectionsFromOverrides(
	overrides: readonly ActiveSkillOverride[] | undefined
): SessionArtifactSelection[] {
	const byKey = new Map<string, SessionArtifactSelection>();

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionActivityOverrideMode.Inherit:
				break;

			case SessionActivityOverrideMode.Deactivate:
				byKey.delete(override.key);
				break;

			case SessionActivityOverrideMode.Activate:
				if (override.value) {
					byKey.set(override.key, override.value);
				}
				break;
		}
	}

	return [...byKey.values()];
}

export function sessionToolOverridesFromOverrides(overrides: readonly ToolOverride[] | undefined): ToolOverride[] {
	const byKey = new Map<string, ToolOverride>();
	const order: string[] = [];
	let replacementStarted = false;

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				continue;

			case SessionCollectionOverrideMode.Remove:
				byKey.delete(override.key);
				continue;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				break;

			case SessionCollectionOverrideMode.Add:
				break;
		}

		if (!override.value) {
			continue;
		}
		if (!byKey.has(override.key)) {
			order.push(override.key);
		}
		byKey.set(override.key, override);
	}

	return order.flatMap(key => {
		const value = byKey.get(key);
		return value ? [value] : [];
	});
}

export function sessionMCPSelectionsFromOverrides(
	overrides: readonly MCPServerOverride[] | undefined
): MCPServerSelection[] {
	const byKey = new Map<string, MCPServerSelection>();
	const order: string[] = [];
	let replacementStarted = false;

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				continue;

			case SessionCollectionOverrideMode.Remove:
				byKey.delete(override.key);
				continue;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				break;

			case SessionCollectionOverrideMode.Add:
				break;
		}

		if (!override.value) {
			continue;
		}
		if (!byKey.has(override.key)) {
			order.push(override.key);
		}
		byKey.set(override.key, override.value);
	}

	return order.flatMap(key => {
		const selection = byKey.get(key);
		return selection ? [selection] : [];
	});
}
