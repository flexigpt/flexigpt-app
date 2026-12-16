import {
	artifactDiagnosticsFromWails,
	artifactFromWails,
	capabilityPlanFromWails,
} from '@/apis/wailsapi/list_item_projection';
import { enumFromWails } from '@/apis/wailsapi/transport';
import {
	ComposeWorkspacePrompt,
	LoadWorkspaceMCPServers,
	LoadWorkspaceSkills,
	ResolveWorkspaceRuntimePlan,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/workspaceruntimewrapper';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { IWorkspaceRuntimeAPI } from '@/appsdk/workspaces/old_workspace_app_interface';
import type {
	WorkspaceMCPServerLoadPlan,
	WorkspacePromptPlan,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
	WorkspaceSkillLoadPlan,
} from '@/appsdk/workspaces/workspace';
import { WorkspaceInsertTarget, WorkspacePromptCompositionStatus } from '@/appsdk/workspaces/workspace';

function projectWorkspacePromptPlan(value: unknown, operation: string): WorkspacePromptPlan {
	const plan = value as WorkspacePromptPlan;

	for (const [index, contribution] of plan.contributions.entries()) {
		contribution.insert = enumFromWails(
			contribution.insert,
			WorkspaceInsertTarget,
			`${operation}.contributions[${index}].insert`
		);
	}

	for (const [index, decision] of plan.decisions.entries()) {
		decision.status = enumFromWails(
			decision.status,
			WorkspacePromptCompositionStatus,
			`${operation}.decisions[${index}].status`
		);
	}

	artifactDiagnosticsFromWails(plan.diagnostics, `${operation}.diagnostics`);
	return plan;
}

function projectWorkspaceSkillLoadPlan(value: unknown, operation: string): WorkspaceSkillLoadPlan {
	const plan = value as WorkspaceSkillLoadPlan;

	for (const [index, skill] of plan.skills.entries()) {
		if (skill.insert !== undefined) {
			skill.insert = enumFromWails(skill.insert, WorkspaceInsertTarget, `${operation}.skills[${index}].insert`);
		}
	}

	return plan;
}

function projectWorkspaceRuntimePlan(value: unknown, operation: string): WorkspaceRuntimePlan {
	const plan = value as WorkspaceRuntimePlan;
	artifactFromWails(plan.workspace.artifact, `${operation}.workspace.artifact`);
	capabilityPlanFromWails(plan.capabilities, `${operation}.capabilities`);
	projectWorkspacePromptPlan(plan.prompt, `${operation}.prompt`);
	projectWorkspaceSkillLoadPlan(plan.skills, `${operation}.skills`);
	return plan;
}

export class WailsWorkspaceRuntimeAPI implements IWorkspaceRuntimeAPI {
	async composeWorkspacePrompt(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspacePromptPlan> {
		return projectWorkspacePromptPlan(
			await ComposeWorkspacePrompt(
				workspace as Parameters<typeof ComposeWorkspacePrompt>[0],
				artifacts as Parameters<typeof ComposeWorkspacePrompt>[1]
			),
			'ComposeWorkspacePrompt'
		);
	}

	async loadWorkspaceMCPServers(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceMCPServerLoadPlan> {
		return (await LoadWorkspaceMCPServers(
			workspace as Parameters<typeof LoadWorkspaceMCPServers>[0],
			artifacts as Parameters<typeof LoadWorkspaceMCPServers>[1]
		)) as WorkspaceMCPServerLoadPlan;
	}

	async loadWorkspaceSkills(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceSkillLoadPlan> {
		return projectWorkspaceSkillLoadPlan(
			await LoadWorkspaceSkills(
				workspace as Parameters<typeof LoadWorkspaceSkills>[0],
				artifacts as Parameters<typeof LoadWorkspaceSkills>[1]
			),
			'LoadWorkspaceSkills'
		);
	}

	async resolveWorkspaceRuntimePlan(
		workspace: ArtifactRef,
		selection: WorkspaceRuntimeSelection
	): Promise<WorkspaceRuntimePlan> {
		return projectWorkspaceRuntimePlan(
			await ResolveWorkspaceRuntimePlan(
				workspace as Parameters<typeof ResolveWorkspaceRuntimePlan>[0],
				selection as Parameters<typeof ResolveWorkspaceRuntimePlan>[1]
			),
			'ResolveWorkspaceRuntimePlan'
		);
	}
}
