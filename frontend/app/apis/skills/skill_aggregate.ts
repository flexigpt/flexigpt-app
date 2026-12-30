import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { ArtifactSkillFilter, ArtifactSkillSummary, ResolvedArtifactSkill } from '@/appsdk/skills/spec/skill';
import { SkillInsert } from '@/appsdk/skills/spec/skill';

import { enumFromWails, fromWails } from '@/apis/apiutils/transport';
import {
	DescribeArtifactSkill,
	GetArtifactSkillsPrompt,
	ListArtifactSkillRefs,
	ResolveArtifactSkill,
	ResolveArtifactSkills,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/skillaggregatewrapper';

export async function getArtifactSkillsPrompt(filter: ArtifactSkillFilter): Promise<string> {
	return await GetArtifactSkillsPrompt(filter as Parameters<typeof GetArtifactSkillsPrompt>[0]);
}

export async function resolveArtifactSkill(skill: ArtifactRef): Promise<ResolvedArtifactSkill> {
	return fromWails<ResolvedArtifactSkill>(
		await ResolveArtifactSkill(skill as Parameters<typeof ResolveArtifactSkill>[0])
	);
}

export async function resolveArtifactSkills(skills: ArtifactRef[]): Promise<ResolvedArtifactSkill[]> {
	return fromWails<ResolvedArtifactSkill[]>(
		await ResolveArtifactSkills(skills as Parameters<typeof ResolveArtifactSkills>[0])
	);
}

export async function listArtifactSkillRefs(filter: ArtifactSkillFilter): Promise<ArtifactRef[]> {
	return fromWails<ArtifactRef[]>(await ListArtifactSkillRefs(filter as Parameters<typeof ListArtifactSkillRefs>[0]));
}

export async function describeArtifactSkill(skill: ArtifactRef): Promise<ArtifactSkillSummary> {
	const summary = fromWails<ArtifactSkillSummary>(
		await DescribeArtifactSkill(skill as Parameters<typeof DescribeArtifactSkill>[0])
	);
	summary.Insert = enumFromWails(summary.Insert, SkillInsert, 'DescribeArtifactSkill.Insert');
	return summary;
}
