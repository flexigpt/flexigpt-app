import { skillAppAPI } from '@/appsdk/app/spec/appapi';

import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import { artifactRefKey, sameArtifactRef } from '@/appsdk/artifacts/lib/artifact_identity_utils';
import { sourceHealthIsUnavailable } from '@/appsdk/artifacts/lib/source_health';

import type { ComposerSkillCatalogItem } from '@/appsdk/skills/spec/skill_app_interface';
import { SkillInsert } from '@/appsdk/skills/spec/skill';
import { getSkillDisplayName } from '@/appsdk/skills/lib/skill_label';

export interface RenderedSkillText {
	key: string;
	label: string;
	text: string;
	revision: number;
	digest?: string;
}

export function hasSkillTag(item: ComposerSkillCatalogItem, tag: string): boolean {
	const normalized = tag.trim().toLowerCase();

	return Boolean(
		normalized &&
		[...(item.tags ?? []), ...(item.document?.tags ?? [])].some(value => value.trim().toLowerCase() === normalized)
	);
}

export function skillCanRenderText(item: ComposerSkillCatalogItem): boolean {
	return (
		item.enabled &&
		item.runtimeResolved &&
		item.state === ArtifactState.Available &&
		!sourceHealthIsUnavailable(item.sourceHealth) &&
		(item.insert === SkillInsert.Instructions || item.insert === SkillInsert.UserMessage)
	);
}

export async function renderSkillTextOnly(
	item: ComposerSkillCatalogItem,
	values: Record<string, string>,
	requiredTag?: string
): Promise<RenderedSkillText> {
	if (!skillCanRenderText(item)) {
		throw new Error('This Skill is unavailable.');
	}

	const details = await skillAppAPI.getArtifactSkillDetails(item.ref, item.revision);

	if (
		details.artifact.revision !== item.revision ||
		details.artifact.rootID !== item.ref.rootID ||
		details.artifact.id !== item.ref.artifactID ||
		details.artifact.state !== ArtifactState.Available ||
		!details.artifact.enabled ||
		details.document.insert !== item.insert
	) {
		throw new Error('The selected Skill changed. Refresh the catalog.');
	}

	if (
		requiredTag &&
		!details.document.tags?.some(tag => tag.trim().toLowerCase() === requiredTag.trim().toLowerCase())
	) {
		throw new Error('The Skill no longer has the required tag.');
	}

	const selection = {
		rootID: item.ref.rootID,
		artifactID: item.ref.artifactID,
		expectedRevision: item.revision,
		...(item.definitionDigest ? { expectedDigest: item.definitionDigest } : {}),
	};

	const declared = details.document.arguments ?? [];

	const args = Object.fromEntries(
		declared.map(argument => [
			argument.name,
			Object.hasOwn(values, argument.name) ? values[argument.name] : (argument.default ?? ''),
		])
	);

	const result =
		item.insert === SkillInsert.UserMessage
			? await skillAppAPI.prepareUserMessageSkillTemplate({
					sessionID: '',
					skill: selection,
					arguments: args,
				})
			: await skillAppAPI.previewInstructionSkill({
					skill: selection,
					arguments: args,
				});

	if (!sameArtifactRef(result.skill, item.ref)) {
		throw new Error('The rendered Skill belongs to another artifact.');
	}

	if (!result.text.trim()) {
		throw new Error('The selected Skill produced empty instructions.');
	}

	if (result.text.length > 128_000) {
		throw new Error('The rendered Skill exceeds the instruction size limit.');
	}

	return {
		key: artifactRefKey(item.ref),
		label: getSkillDisplayName(item),
		text: result.text,
		revision: item.revision,
		digest: item.definitionDigest,
	};
}
