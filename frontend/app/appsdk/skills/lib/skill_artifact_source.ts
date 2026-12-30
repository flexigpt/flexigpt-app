import { skillAppAPI } from '@/appsdk/app/spec/appapi';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type { ViewArtifactSourceValue } from '@/appsdk/artifacts/components/view_artifact_source';

import type { ArtifactSkillDetails } from '@/appsdk/skills/spec/skill';
import { canonicalSkillSource as canonicalSkillDocumentSource } from '@/appsdk/skills/lib/skill_source';

export { canonicalSkillSource } from '@/appsdk/skills/lib/skill_source';

export interface LoadedSkillSource {
	details: ArtifactSkillDetails;
	revision: number;
}

async function resolveCurrentSkillRevision(ref: ArtifactRef): Promise<number> {
	const resolved = await skillAppAPI.resolveArtifactSkill(ref);

	return resolved.Revision;
}

/**
 * A pinned template must not silently switch revisions. A read-only details
 * view can explicitly opt into resolving a newer revision after a stale read.
 */
export async function loadSkillArtifactSource(
	ref: ArtifactRef,
	expectedRevision?: number,
	allowCurrentOnStale = false
): Promise<ViewArtifactSourceValue<LoadedSkillSource>> {
	let revision = expectedRevision ?? (await resolveCurrentSkillRevision(ref));
	let details: ArtifactSkillDetails;

	try {
		details = await skillAppAPI.getArtifactSkillDetails(ref, revision);
	} catch (cause) {
		if (!allowCurrentOnStale || expectedRevision === undefined) {
			throw cause;
		}

		const currentRevision = await resolveCurrentSkillRevision(ref);

		if (currentRevision === revision) {
			throw cause;
		}

		revision = currentRevision;
		details = await skillAppAPI.getArtifactSkillDetails(ref, revision);
	}

	if (details.artifact.revision !== revision && !allowCurrentOnStale) {
		throw new Error('The Skill changed. Refresh it before using this source.');
	}

	const loaded: LoadedSkillSource = {
		details,
		revision: details.artifact.revision,
	};

	return {
		data: loaded,
		text: canonicalSkillDocumentSource(details.document),
		fileName: 'SKILL.md',
		extension: 'md',
	};
}
