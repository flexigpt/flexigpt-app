import type {
	ArtifactRef,
	ArtifactSourceHealth,
	ArtifactSourceID,
	ArtifactState,
} from '@/appsdk/artifacts/spec/artifact';

import type { SkillInsert, StoreSkillListItem } from '@/appsdk/skills/spec/skill';
import type { ComposerSkillCatalogItem } from '@/appsdk/skills/spec/skill_app_interface';
import { getSkillSourceLabel } from '@/appsdk/skills/lib/skill_label';

export interface SkillDetailsSubject {
	ref: ArtifactRef;
	revision?: number;
	displayName?: string;
	name?: string;
	description?: string;
	state?: ArtifactState;
	enabled?: boolean;
	builtIn?: boolean;
	managed?: boolean;
	runtimeResolved?: boolean;
	insert?: SkillInsert;
	sourceID?: ArtifactSourceID;
	sourceHealth?: ArtifactSourceHealth;
	hasArguments?: boolean;
	hasResources?: boolean;
	sourceLabel?: string;
}

interface StoreSkillDetailsOptions {
	sourceLabel?: string;
}

interface SkillDetailsReferenceOptions {
	displayName?: string;
	name?: string;
	description?: string;
	enabled?: boolean;
	state?: ArtifactState;
	builtIn?: boolean;
	managed?: boolean;
	runtimeResolved?: boolean;
	sourceLabel?: string;
}

export function skillDetailsSubjectFromComposerSkill(skill: ComposerSkillCatalogItem): SkillDetailsSubject {
	return {
		ref: {
			rootID: skill.ref.rootID,
			artifactID: skill.ref.artifactID,
		},
		revision: skill.revision,
		displayName: skill.displayName,
		name: skill.name,
		description: skill.description,
		state: skill.state,
		enabled: skill.enabled,
		builtIn: skill.builtIn,
		managed: skill.managed,
		runtimeResolved: skill.runtimeResolved,
		insert: skill.insert,
		sourceID: skill.sourceID,
		sourceHealth: skill.sourceHealth,
		hasArguments: skill.hasArguments,
		hasResources: skill.hasResources,
		sourceLabel: getSkillSourceLabel(skill),
	};
}

export function skillDetailsSubjectFromStoreSkill(
	skill: StoreSkillListItem,
	options: StoreSkillDetailsOptions = {}
): SkillDetailsSubject {
	return {
		ref: {
			rootID: skill.ref.rootID,
			artifactID: skill.ref.artifactID,
		},
		revision: skill.revision,
		displayName: skill.displayName,
		name: skill.name,
		description: skill.description,
		state: skill.state,
		enabled: skill.enabled,
		builtIn: skill.builtIn,
		managed: skill.managed,
		sourceID: skill.sourceID,
		sourceHealth: skill.sourceHealth,
		sourceLabel: options.sourceLabel ?? getSkillSourceLabel(skill),
	};
}

export function skillDetailsSubjectFromReference(
	ref: ArtifactRef,
	options: SkillDetailsReferenceOptions = {}
): SkillDetailsSubject {
	return {
		ref: {
			rootID: ref.rootID,
			artifactID: ref.artifactID,
		},
		displayName: options.displayName,
		name: options.name,
		description: options.description,
		state: options.state,
		enabled: options.enabled,
		builtIn: options.builtIn,
		managed: options.managed,
		runtimeResolved: options.runtimeResolved,
		sourceLabel: options.sourceLabel,
	};
}
