import type { AgentView } from '@/appsdk/agents/spec/agent';

import type {
	ArtifactSourceHealth,
	ArtifactSourceSummary,
	CapabilityPlan,
	CapabilityTarget,
} from '@/appsdk/artifacts/spec/artifact';
import type {
	ArtifactPluginMembershipView,
	PluginCapabilityPlan,
	PluginDirectMembership,
	PluginListItem,
	PluginView,
} from '@/appsdk/artifacts/spec/plugin';
import {
	ArtifactDiagnosticSeverity,
	ArtifactSourceHealthStatus,
	ArtifactState,
	CapabilityResolutionStatus,
	CapabilityTargetForm,
	CapabilityTargetProvenance,
} from '@/appsdk/artifacts/spec/artifact';
import {
	PluginMemberForm as PluginMemberFormValue,
	PluginMembershipMode as PluginMembershipModeValue,
} from '@/appsdk/artifacts/spec/plugin';

import type { MCPPolicyListItem, MCPServerListItem } from '@/appsdk/mcps/spec/mcp';

import type { StoreSkillListItem } from '@/appsdk/skills/spec/skill';

import type { ToolListItem } from '@/appsdk/tools/spec/tool';

import type { WorkspaceDirectoryListItem, WorkspacePage } from '@/appsdk/workspaces/spec/workspace';

import { enumFromWails, fromWails, jsonFromWails } from '@/apis/apiutils/transport';

type Raw = Record<string, unknown>;

function raw(value: unknown): Raw | undefined {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}

	return fromWails<Raw>(value);
}

function each(value: unknown, project: (value: unknown, index: number) => void): void {
	if (Array.isArray(value)) {
		value.forEach((item, index) => {
			project(item, index);
		});
	}
}

function projectArtifactDiagnostic(value: unknown, field: string): void {
	const diagnostic = raw(value);

	if (!diagnostic) {
		return;
	}

	diagnostic.severity = enumFromWails(diagnostic.severity, ArtifactDiagnosticSeverity, `${field}.severity`);
}

export function artifactDiagnosticsFromWails(value: unknown, field: string): void {
	each(value, (diagnostic, index) => {
		projectArtifactDiagnostic(diagnostic, `${field}[${index}]`);
	});
}

export function sourceHealthFromWails(value: unknown, field: string): ArtifactSourceHealth {
	const health = raw(value);

	if (!health) {
		throw new Error(`Invalid ${field}: expected a SourceHealth object.`);
	}

	health.status = enumFromWails(health.status, ArtifactSourceHealthStatus, `${field}.status`);
	artifactDiagnosticsFromWails(health.diagnostics, `${field}.diagnostics`);

	return value as ArtifactSourceHealth;
}

export function artifactSourceSummaryFromWails(value: unknown, field: string): ArtifactSourceSummary {
	const source = raw(value);

	if (!source) {
		throw new Error(`Invalid ${field}: expected a Source summary object.`);
	}

	sourceHealthFromWails(source.health, `${field}.health`);
	return value as ArtifactSourceSummary;
}

export function artifactFromWails(value: unknown, field: string): void {
	const artifact = raw(value);
	if (!artifact) {
		return;
	}

	artifact.state = enumFromWails(artifact.state, ArtifactState, `${field}.state`);
	artifactDiagnosticsFromWails(artifact.diagnostics, `${field}.diagnostics`);
}

function projectArtifact(value: unknown, field: string): void {
	artifactFromWails(value, field);
}

function projectJSONRecord(value: unknown, field: string): void {
	const record = raw(value);
	if (!record) {
		return;
	}

	Object.entries(record).forEach(([key, rawJSON]) => {
		record[key] = jsonFromWails(rawJSON, `${field}.${key}`);
	});
}

export function capabilityTargetFromWails(value: unknown, field: string): CapabilityTarget {
	const target = raw(value);

	if (target) {
		enumFromWails(target.form, CapabilityTargetForm, `${field}.form`);
		enumFromWails(target.provenance, CapabilityTargetProvenance, `${field}.provenance`);
	}

	return value as CapabilityTarget;
}

function projectOccurrence(value: unknown, field: string): void {
	const occurrence = raw(value);
	if (!occurrence) {
		return;
	}

	enumFromWails(occurrence.status, CapabilityResolutionStatus, `${field}.status`);

	if (occurrence.target !== null && occurrence.target !== undefined) {
		capabilityTargetFromWails(occurrence.target, `${field}.target`);
	}

	projectJSONRecord(occurrence.overrides, `${field}.overrides`);
	projectJSONRecord(occurrence.use, `${field}.use`);
}

export function capabilityPlanFromWails(value: unknown, operation: string): CapabilityPlan {
	const plan = raw(value);

	if (plan) {
		if (plan.rootTarget !== null && plan.rootTarget !== undefined) {
			capabilityTargetFromWails(plan.rootTarget, `${operation}.rootTarget`);
		}

		each(plan.occurrences, (occurrence, index) => {
			projectOccurrence(occurrence, `${operation}.occurrences[${index}]`);
		});
	}

	return value as CapabilityPlan;
}

function projectMembership(value: unknown, field: string): void {
	const membership = raw(value);
	if (!membership) {
		return;
	}

	enumFromWails(membership.mode, PluginMembershipModeValue, `${field}.mode`);
	each(membership.allowedForms, (form, index) => {
		enumFromWails(form, PluginMemberFormValue, `${field}.allowedForms[${index}]`);
	});
}

export function pluginViewFromWails(value: unknown, operation: string): PluginView {
	const view = value as PluginView;
	projectArtifact(view.artifact, `${operation}.artifact`);
	projectMembership(view.membership, `${operation}.membership`);
	return view;
}

export function pluginResultFromWails(value: unknown, operation: string): unknown {
	const result = fromWails<{ plugin: PluginView }>(value);
	pluginViewFromWails(result.plugin, `${operation}.plugin`);
	return value;
}

export function pluginCapabilityPlanFromWails(value: unknown, operation: string): PluginCapabilityPlan {
	const plan = value as PluginCapabilityPlan;
	pluginViewFromWails(plan.plugin, `${operation}.plugin`);
	each(plan.occurrences, (occurrence, index) => {
		projectOccurrence(occurrence, `${operation}.occurrences[${index}]`);
	});
	return plan;
}

export function pluginDirectMembershipFromWails(value: unknown, operation: string): PluginDirectMembership {
	const membership = value as PluginDirectMembership;
	pluginViewFromWails(membership.plugin, `${operation}.plugin`);

	each(membership.members, (memberValue, memberIndex) => {
		const member = raw(memberValue);
		if (!member) {
			return;
		}

		enumFromWails(member.status, CapabilityResolutionStatus, `${operation}.members[${memberIndex}].status`);

		if (member.target !== null && member.target !== undefined) {
			capabilityTargetFromWails(member.target, `${operation}.members[${memberIndex}].target`);
		}

		each(member.selectorMatches, (matchValue, matchIndex) => {
			const match = raw(matchValue);
			if (!match) {
				return;
			}

			enumFromWails(
				match.status,
				CapabilityResolutionStatus,
				`${operation}.members[${memberIndex}].selectorMatches[${matchIndex}].status`
			);

			if (match.target !== null && match.target !== undefined) {
				capabilityTargetFromWails(
					match.target,
					`${operation}.members[${memberIndex}].selectorMatches[${matchIndex}].target`
				);
			}
		});
	});

	return membership;
}

export function artifactPluginMembershipFromWails(value: unknown, operation: string): ArtifactPluginMembershipView {
	const membership = value as ArtifactPluginMembershipView;
	enumFromWails(membership.status, CapabilityResolutionStatus, `${operation}.status`);
	return membership;
}

export function pluginListItemFromWails(value: unknown, field: string): PluginListItem {
	const item = value as PluginListItem;
	enumFromWails(item.state, ArtifactState, `${field}.state`);
	return item;
}

export function agentViewFromWails(value: unknown, field: string): AgentView {
	const item = value as AgentView;
	enumFromWails(item.state, ArtifactState, `${field}.state`);
	return item;
}

export function toolListItemFromWails(value: unknown, field: string): ToolListItem {
	const item = value as ToolListItem;
	enumFromWails(item.state, ArtifactState, `${field}.state`);
	return item;
}

export function storeSkillListItemFromWails(value: unknown, field: string): StoreSkillListItem {
	const item = value as StoreSkillListItem;

	enumFromWails(item.state, ArtifactState, `${field}.state`);
	sourceHealthFromWails(item.sourceHealth, `${field}.sourceHealth`);
	return item;
}

export function mcpServerListItemFromWails(value: unknown, field: string): MCPServerListItem {
	const item = value as MCPServerListItem;
	enumFromWails(item.state, ArtifactState, `${field}.state`);
	return item;
}

export function mcpPolicyListItemFromWails(value: unknown, field: string): MCPPolicyListItem {
	const item = value as MCPPolicyListItem;
	enumFromWails(item.state, ArtifactState, `${field}.state`);
	return item;
}

function workspaceDirectoryListItemFromWails(value: unknown, field: string): WorkspaceDirectoryListItem {
	const item = value as WorkspaceDirectoryListItem;

	sourceHealthFromWails(item.directoryHealth, `${field}.directoryHealth`);
	sourceHealthFromWails(item.policyHealth, `${field}.policyHealth`);
	return item;
}

export function projectWorkspacePage(value: unknown, field: string): WorkspacePage {
	const page = value as WorkspacePage;
	if (page.items) {
		page.items.forEach((directory, index) => {
			workspaceDirectoryListItemFromWails(directory, `${field}.items[${index}]`);
		});
	}
	return page;
}
