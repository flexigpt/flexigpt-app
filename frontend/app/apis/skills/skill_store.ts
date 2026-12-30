import type {
	Artifact,
	ArtifactRef,
	ArtifactRootID,
	ArtifactSourceID,
	ArtifactSourceSummary,
	CapabilityPlan,
} from '@/appsdk/artifacts/spec/artifact';
import type {
	AddPluginArtifactMemberRequest,
	AddPluginMemberRequest,
	ArtifactPluginMembershipView,
	CreatePluginRequest,
	DeletePluginRequest,
	PluginCapabilityPlan,
	PluginListItem,
	PluginView,
	RemovePluginMemberRequest,
	UpdatePluginRequest,
} from '@/appsdk/artifacts/spec/plugin';

import type {
	ArtifactSkillDetails,
	ManagedSkillCreateRequest,
	ManagedSkillCreateResult,
	ManagedSkillReplaceRequest,
	ManagedSkillReplaceResult,
	SkillDirectoryRegistration,
	SkillPathRegistration,
	SkillPathRegistrationResult,
	StoreManagedSkillDocument,
	StoreSkillListItem,
} from '@/appsdk/skills/spec/skill';
import { SkillInsert } from '@/appsdk/skills/spec/skill';

import {
	artifactFromWails,
	artifactPluginMembershipFromWails,
	artifactSourceSummaryFromWails,
	capabilityPlanFromWails,
	pluginCapabilityPlanFromWails,
	pluginListItemFromWails,
	pluginResultFromWails,
	pluginViewFromWails,
	storeSkillListItemFromWails,
} from '@/apis/apiutils/list_item_projection';
import { enumFromWails, fromWails, goBytesToWails, toWails } from '@/apis/apiutils/transport';
import {
	AddSkillPath,
	AddSkillPluginMember,
	AttachSkillArtifactToPlugin,
	CreateManagedSkill,
	CreateSkillPlugin,
	DeleteSkillPlugin,
	GetArtifactSkillDetails,
	GetManagedSkillDocument,
	GetSkill,
	GetSkillPlugin,
	ListSkillPluginMemberships,
	ListSkillPlugins,
	ListSkillPluginsForManagement,
	ListSkills,
	ListSkillsForManagement,
	PurgeSkill,
	RefreshSkillSource,
	RegisterSkillDirectory,
	RemoveSkillPluginMember,
	ReplaceManagedSkill,
	ResolveSkillCapabilities,
	ResolveSkillPlugin,
	SetSkillEnabled,
	SetSkillPluginEnabled,
	UpdateSkillPlugin,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/skillstorewrapper';

function managedSkillRequestForWails<T extends ManagedSkillCreateRequest | ManagedSkillReplaceRequest>(request: T) {
	const { files, skillMD, ...rest } = request;

	return {
		...rest,
		...(skillMD === undefined
			? {}
			: {
					skillMD: goBytesToWails(skillMD, 'ManagedSkillRequest.skillMD'),
				}),
		...(files === undefined
			? {}
			: {
					files: files.map((file, index) => ({
						...file,
						content: goBytesToWails(file.content, `ManagedSkillRequest.files[${index}].content`),
					})),
				}),
	};
}

export async function getArtifactSkillDetails(
	skill: ArtifactRef,
	expectedRevision: number
): Promise<ArtifactSkillDetails> {
	const details = fromWails<ArtifactSkillDetails>(
		await GetArtifactSkillDetails(skill as Parameters<typeof GetArtifactSkillDetails>[0], expectedRevision)
	);
	artifactFromWails(details.artifact, 'GetArtifactSkillDetails.artifact');
	enumFromWails(details.document.insert, SkillInsert, 'GetArtifactSkillDetails.document.insert');
	return details;
}

export async function addSkillPluginMember(request: AddPluginMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await AddSkillPluginMember(request as Parameters<typeof AddSkillPluginMember>[0]),
		'AddSkillPluginMember'
	);
}

export async function addSkillPath(request: SkillPathRegistration): Promise<SkillPathRegistrationResult> {
	const result = fromWails<SkillPathRegistrationResult>(
		await AddSkillPath(request as Parameters<typeof AddSkillPath>[0])
	);
	artifactFromWails(result.artifact, 'AddSkillPath.artifact');
	artifactSourceSummaryFromWails(result.source, 'AddSkillPath.source');
	return result;
}

export async function attachSkillArtifactToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await AttachSkillArtifactToPlugin(request as Parameters<typeof AttachSkillArtifactToPlugin>[0]),
		'AttachSkillArtifactToPlugin'
	);
}

export async function createManagedSkill(request: ManagedSkillCreateRequest): Promise<ManagedSkillCreateResult> {
	const wailsRequest = managedSkillRequestForWails(request);

	const result = fromWails<ManagedSkillCreateResult>(
		pluginResultFromWails(
			await CreateManagedSkill(toWails<Parameters<typeof CreateManagedSkill>[0]>(wailsRequest)),
			'CreateManagedSkill'
		)
	);
	artifactFromWails(result.artifact, 'CreateManagedSkill.artifact');
	return result;
}

export async function replaceManagedSkill(request: ManagedSkillReplaceRequest): Promise<ManagedSkillReplaceResult> {
	const wailsRequest = managedSkillRequestForWails(request);

	const result = fromWails<ManagedSkillReplaceResult>(
		pluginResultFromWails(
			await ReplaceManagedSkill(toWails<Parameters<typeof ReplaceManagedSkill>[0]>(wailsRequest)),
			'ReplaceManagedSkill'
		)
	);
	artifactFromWails(result.artifact, 'ReplaceManagedSkill.artifact');
	return result;
}

export async function createSkillPlugin(request: CreatePluginRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await CreateSkillPlugin(request as Parameters<typeof CreateSkillPlugin>[0]),
		'CreateSkillPlugin'
	);
}

export async function deleteSkillPlugin(request: DeletePluginRequest): Promise<void> {
	await DeleteSkillPlugin(request as Parameters<typeof DeleteSkillPlugin>[0]);
}

export async function getManagedSkillDocument(skill: ArtifactRef): Promise<StoreManagedSkillDocument> {
	const managed = fromWails<StoreManagedSkillDocument>(
		await GetManagedSkillDocument(skill as Parameters<typeof GetManagedSkillDocument>[0])
	);
	artifactFromWails(managed.artifact, 'GetManagedSkillDocument.artifact');
	enumFromWails(managed.document.insert, SkillInsert, 'GetManagedSkillDocument.document.insert');
	return managed;
}

export async function getSkill(skill: ArtifactRef): Promise<Artifact> {
	const artifact = fromWails<Artifact>(await GetSkill(skill as Parameters<typeof GetSkill>[0]));
	artifactFromWails(artifact, 'GetSkill');
	return artifact;
}

export async function getSkillPlugin(plugin: ArtifactRef): Promise<PluginView> {
	return pluginViewFromWails(await GetSkillPlugin(plugin as Parameters<typeof GetSkillPlugin>[0]), 'GetSkillPlugin');
}

export async function listSkillPluginMemberships(skill: ArtifactRef): Promise<ArtifactPluginMembershipView[]> {
	const memberships = fromWails<ArtifactPluginMembershipView[]>(
		await ListSkillPluginMemberships(skill as Parameters<typeof ListSkillPluginMemberships>[0])
	);
	memberships.forEach((membership, index) =>
		artifactPluginMembershipFromWails(membership, `ListSkillPluginMemberships[${index}]`)
	);
	return memberships;
}

export async function listSkillPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]> {
	const plugins = fromWails<PluginListItem[]>(await ListSkillPlugins(rootID as Parameters<typeof ListSkillPlugins>[0]));
	plugins.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListSkillPlugins[${index}]`));
	return plugins;
}

export async function listSkillPluginsForManagement(): Promise<PluginListItem[]> {
	const plugins = fromWails<PluginListItem[]>(await ListSkillPluginsForManagement());
	plugins.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListSkillPluginsForManagement[${index}]`));
	return plugins;
}

export async function listSkills(rootID: ArtifactRootID): Promise<StoreSkillListItem[]> {
	const skills = fromWails<StoreSkillListItem[]>(await ListSkills(rootID as Parameters<typeof ListSkills>[0]));
	skills.forEach((skill, index) => storeSkillListItemFromWails(skill, `ListSkills[${index}]`));
	return skills;
}

export async function listSkillsForManagement(): Promise<StoreSkillListItem[]> {
	const skills = fromWails<StoreSkillListItem[]>(await ListSkillsForManagement());
	skills.forEach((skill, index) => storeSkillListItemFromWails(skill, `ListSkillsForManagement[${index}]`));
	return skills;
}

export async function purgeSkill(skill: ArtifactRef, expectedRevision: number): Promise<void> {
	await PurgeSkill(skill as Parameters<typeof PurgeSkill>[0], expectedRevision);
}

export async function refreshSkillSource(rootID: ArtifactRootID, sourceID: ArtifactSourceID): Promise<void> {
	await RefreshSkillSource(
		rootID as Parameters<typeof RefreshSkillSource>[0],
		sourceID as Parameters<typeof RefreshSkillSource>[1]
	);
}

export async function registerSkillDirectory(request: SkillDirectoryRegistration): Promise<ArtifactSourceSummary> {
	const source = fromWails<ArtifactSourceSummary>(
		await RegisterSkillDirectory(request as Parameters<typeof RegisterSkillDirectory>[0])
	);
	artifactSourceSummaryFromWails(source, 'RegisterSkillDirectory');
	return source;
}

export async function removeSkillPluginMember(request: RemovePluginMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await RemoveSkillPluginMember(request as Parameters<typeof RemoveSkillPluginMember>[0]),
		'RemoveSkillPluginMember'
	);
}

export async function resolveSkillCapabilities(skill: ArtifactRef): Promise<CapabilityPlan> {
	return capabilityPlanFromWails(
		await ResolveSkillCapabilities(skill as Parameters<typeof ResolveSkillCapabilities>[0]),
		'ResolveSkillCapabilities'
	);
}

export async function resolveSkillPlugin(plugin: ArtifactRef): Promise<PluginCapabilityPlan> {
	return pluginCapabilityPlanFromWails(
		await ResolveSkillPlugin(plugin as Parameters<typeof ResolveSkillPlugin>[0]),
		'ResolveSkillPlugin'
	);
}

export async function setSkillPluginEnabled(
	plugin: ArtifactRef,
	expectedRevision: number,
	enabled: boolean
): Promise<PluginView> {
	return pluginViewFromWails(
		await SetSkillPluginEnabled(plugin as Parameters<typeof SetSkillPluginEnabled>[0], expectedRevision, enabled),
		'SetSkillPluginEnabled'
	);
}

export async function setSkillEnabled(
	skill: ArtifactRef,
	expectedRevision: number,
	enabled: boolean
): Promise<Artifact> {
	const artifact = fromWails<Artifact>(
		await SetSkillEnabled(skill as Parameters<typeof SetSkillEnabled>[0], expectedRevision, enabled)
	);
	artifactFromWails(artifact, 'SetSkillEnabled');
	return artifact;
}

export async function updateSkillPlugin(request: UpdatePluginRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await UpdateSkillPlugin(request as Parameters<typeof UpdateSkillPlugin>[0]),
		'UpdateSkillPlugin'
	);
}
