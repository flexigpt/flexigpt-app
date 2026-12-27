import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type { PluginListItem } from '@/appsdk/artifacts/spec/plugin';
import { artifactRefKey, ArtifactState } from '@/appsdk/artifacts/spec/artifact';

function normalizedLabel(value: string): string {
	return value.replaceAll(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function getPrimaryUserFacingLabel(...candidates: Array<string | null | undefined>): string {
	for (const candidate of candidates) {
		const value = candidate?.trim();
		if (value) {
			return value;
		}
	}
	return 'Unnamed item';
}

function getDistinctUserFacingLabel(primary: string, candidate: string | null | undefined): string | undefined {
	const value = candidate?.trim();
	return value && normalizedLabel(primary) !== normalizedLabel(value) ? value : undefined;
}

export function skillRefKey(ref: ArtifactRef): string {
	return artifactRefKey(ref);
}

export function skillArtifactKey(ref: ArtifactRef): string {
	return JSON.stringify([ref.rootID, ref.artifactID]);
}

export function canManageSkillPlugin(plugin: PluginListItem): boolean {
	return !plugin.builtIn && (plugin.baseline || plugin.editable);
}

export function canWriteSkillPlugin(plugin: PluginListItem): boolean {
	return canManageSkillPlugin(plugin) && plugin.enabled && plugin.state === ArtifactState.Available;
}

export function sameSkillArtifact(left: ArtifactRef, right: ArtifactRef): boolean {
	return left.rootID === right.rootID && left.artifactID === right.artifactID;
}

function isSkillArtifactRef(ref: unknown): ref is ArtifactRef {
	if (ref === null || typeof ref !== 'object') {
		return false;
	}
	const value = ref as Partial<ArtifactRef>;
	return (
		typeof value.rootID === 'string' &&
		value.rootID.trim().length > 0 &&
		typeof value.artifactID === 'string' &&
		value.artifactID.trim().length > 0
	);
}

function dedupeSkillRefs(refs: ArtifactRef[] | null | undefined): ArtifactRef[] {
	const seen = new Set<string>();
	const out: ArtifactRef[] = [];
	for (const r of refs ?? []) {
		if (!isSkillArtifactRef(r)) {
			continue;
		}
		const key = skillRefKey(r);
		if (!seen.has(key)) {
			seen.add(key);
			out.push({ rootID: r.rootID, artifactID: r.artifactID });
		}
	}
	return out;
}

export const normalizeSkillRefs = (refs: ArtifactRef[] | null | undefined): ArtifactRef[] => {
	return dedupeSkillRefs(refs ?? []);
};

interface SkillPresentationSource {
	name?: string;
	displayName?: string;
}

export interface SkillPresentationItem {
	name?: string;
	displayName?: string;
	builtIn?: boolean;
	managed?: boolean;
	plugins?: readonly SkillPresentationSource[];
}

function normalized(value: string | undefined): string {
	return value?.trim() ?? '';
}

export function getSkillDisplayName(skill: Pick<SkillPresentationItem, 'displayName' | 'name'>): string {
	const label = getPrimaryUserFacingLabel(skill.displayName ?? '', skill.name ?? '');

	return normalized(label) || 'Untitled Skill';
}

export function getSkillSecondaryLabel(skill: Pick<SkillPresentationItem, 'displayName' | 'name'>): string | undefined {
	const displayName = normalized(skill.displayName);
	const logicalName = normalized(skill.name);

	if (!displayName || !logicalName) {
		return undefined;
	}

	return normalized(getDistinctUserFacingLabel(displayName, logicalName)) || undefined;
}

export function getSkillSourceLabel(skill: SkillPresentationItem): string {
	if (skill.builtIn) {
		return 'Built-in';
	}

	const sourceNames = [
		...new Set((skill.plugins ?? []).map(plugin => normalized(plugin.displayName || plugin.name)).filter(Boolean)),
	];

	if (sourceNames.length === 1) {
		return sourceNames[0];
	}

	if (sourceNames.length > 1) {
		return `${sourceNames.length} sources`;
	}

	return skill.managed ? 'Managed' : 'External';
}
