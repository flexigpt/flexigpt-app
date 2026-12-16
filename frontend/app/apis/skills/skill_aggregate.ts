import { enumFromWails, fromWails } from '@/apis/apiutils/transport';
import {
	DescribeArtifactSkill,
	GetArtifactSkillsPrompt,
	ListArtifactSkillRefs,
	ResolveArtifactSkill,
	ResolveArtifactSkills,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/skillaggregatewrapper';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { ISkillAggregateAPI } from '@/appsdk/skills/old_skill_app_interface';
import type { ArtifactSkillFilter, ArtifactSkillSummary, ResolvedArtifactSkill } from '@/appsdk/skills/skill';
import { SkillInsert } from '@/appsdk/skills/skill';

export class WailsSkillAggregateAPI implements ISkillAggregateAPI {
	async getArtifactSkillsPrompt(filter: ArtifactSkillFilter): Promise<string> {
		return await GetArtifactSkillsPrompt(filter as Parameters<typeof GetArtifactSkillsPrompt>[0]);
	}

	async resolveArtifactSkill(skill: ArtifactRef): Promise<ResolvedArtifactSkill> {
		return fromWails<ResolvedArtifactSkill>(
			await ResolveArtifactSkill(skill as Parameters<typeof ResolveArtifactSkill>[0])
		);
	}

	async resolveArtifactSkills(skills: ArtifactRef[]): Promise<ResolvedArtifactSkill[]> {
		return fromWails<ResolvedArtifactSkill[]>(
			await ResolveArtifactSkills(skills as Parameters<typeof ResolveArtifactSkills>[0])
		);
	}

	async listArtifactSkillRefs(filter: ArtifactSkillFilter): Promise<ArtifactRef[]> {
		return fromWails<ArtifactRef[]>(await ListArtifactSkillRefs(filter as Parameters<typeof ListArtifactSkillRefs>[0]));
	}

	async describeArtifactSkill(skill: ArtifactRef): Promise<ArtifactSkillSummary> {
		const summary = fromWails<ArtifactSkillSummary>(
			await DescribeArtifactSkill(skill as Parameters<typeof DescribeArtifactSkill>[0])
		);
		summary.Insert = enumFromWails(summary.Insert, SkillInsert, 'DescribeArtifactSkill.Insert');
		return summary;
	}
}
