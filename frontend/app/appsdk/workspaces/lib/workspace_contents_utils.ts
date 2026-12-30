import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { WorkspacePromptContribution, WorkspaceRuntimePlan } from '@/appsdk/workspaces/spec/workspace';
import { WorkspaceInsertTarget } from '@/appsdk/workspaces/spec/workspace';

export interface WorkspaceContentSelectionState {
	selectedContextIDs: ReadonlySet<string>;
	selectedSkillIDs: ReadonlySet<string>;
	selectedMCPIDs: ReadonlySet<string>;
	activeSkillIDs?: ReadonlySet<string>;
}

export interface WorkspaceContentCounts {
	instructionFiles: number;
	referenceFiles: number;
	skills: number;
	mcpServers: number;
}

export interface WorkspacePathParts {
	name: string;
	directory: string;
	path: string;
}

export function normalizeWorkspacePath(locator: string | undefined): string {
	if (!locator) {
		return '';
	}

	const normalized = locator.replaceAll('\\', '/').replace(/^\.\/+/, '');

	return normalized === '.' ? '' : normalized;
}

function isWorkspaceManifestPath(locator: string): boolean {
	const filename =
		locator
			.replaceAll('\\', '/')
			.split('/')
			.findLast(segment => segment.length > 0)
			?.toLowerCase() ?? '';

	return (
		filename === 'workspace.yaml' ||
		filename === 'workspace.yml' ||
		filename === 'workspace.json' ||
		filename.endsWith('.workspace.yaml') ||
		filename.endsWith('.workspace.yml') ||
		filename.endsWith('.workspace.json')
	);
}

export function workspacePathParts(locator: string | undefined): WorkspacePathParts {
	const normalized = normalizeWorkspacePath(locator);

	if (!normalized) {
		return {
			name: '',
			directory: '',
			path: '',
		};
	}

	const segments = normalized.split('/').filter(Boolean);
	const name = segments.pop() ?? normalized;

	return {
		name,
		directory: segments.join('/'),
		path: normalized,
	};
}

export function contributionSourceLocators(context: WorkspacePromptContribution): string[] {
	const unique = new Set<string>();

	for (const value of context.sourceLocators ?? []) {
		const normalized = normalizeWorkspacePath(value);

		if (normalized) {
			unique.add(normalized);
		}
	}

	if (unique.size === 0) {
		const fallback = normalizeWorkspacePath(context.locator);

		if (fallback && !isWorkspaceManifestPath(fallback)) {
			unique.add(fallback);
		}
	}

	return [...unique];
}

export function includedContextCount(context: WorkspacePromptContribution): number {
	const locators = contributionSourceLocators(context);

	if (locators.length > 0) {
		return locators.length;
	}

	return context.includedBytes > 0 ? 1 : 0;
}

export function hasVisibleContext(context: WorkspacePromptContribution): boolean {
	return contributionSourceLocators(context).length > 0 || context.includedBytes > 0;
}

export function getWorkspaceContentCounts(
	plan: WorkspaceRuntimePlan | undefined,
	selection?: Partial<WorkspaceContentSelectionState>
): WorkspaceContentCounts {
	if (!plan) {
		return {
			instructionFiles: 0,
			referenceFiles: 0,
			skills: 0,
			mcpServers: 0,
		};
	}

	let instructionFiles = 0;
	let referenceFiles = 0;

	for (const context of plan.prompt.contributions) {
		if (!hasVisibleContext(context)) {
			continue;
		}

		if (selection?.selectedContextIDs && !selection.selectedContextIDs.has(artifactRefKey(context.artifact))) {
			continue;
		}

		if (context.insert === WorkspaceInsertTarget.Instructions) {
			instructionFiles += includedContextCount(context);
		} else {
			referenceFiles += includedContextCount(context);
		}
	}

	const skills = plan.skills.skills.filter(skill => {
		return !selection?.selectedSkillIDs || selection.selectedSkillIDs.has(artifactRefKey(skill.artifact));
	}).length;

	const mcpServers = plan.mcpServers.servers.filter(server => {
		return !selection?.selectedMCPIDs || selection.selectedMCPIDs.has(artifactRefKey(server.artifact));
	}).length;

	return {
		instructionFiles,
		referenceFiles,
		skills,
		mcpServers,
	};
}
