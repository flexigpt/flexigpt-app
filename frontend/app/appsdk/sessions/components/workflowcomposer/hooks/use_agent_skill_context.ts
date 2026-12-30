import { useEffect, useMemo, useState } from 'react';

import { agentAppAPI } from '@/appsdk/app/spec/appapi';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { CapabilityResolutionStatus, CapabilityTargetForm } from '@/appsdk/artifacts/spec/artifact';

import { WorkflowBindingTargetFamily } from '@/appsdk/sessions/spec/workflow_base';
import type { WorkflowSessionDraft } from '@/appsdk/sessions/components/workflowcomposer/hooks/use_workflow_draft';

export interface ComposerAgentSkillContext {
	key: string;
	agent: ArtifactRef;
	agentDisplayName: string;
	skill: ArtifactRef;
	skillDisplayName: string;
	available: boolean;
	unavailableReason?: string;
}

interface SelectedAgent {
	ref: ArtifactRef;
	displayName: string;
}

interface AgentSkillResult {
	key: string;
	skills: ComposerAgentSkillContext[];
	error?: string;
}

interface AgentSkillSelectionInputs {
	entryBindings: NonNullable<WorkflowSessionDraft['entry']>['bindings'] | undefined;
	selectedBindings: NonNullable<WorkflowSessionDraft['selection']>['bindings'] | undefined;
}

function artifactKey(ref: ArtifactRef): string {
	return JSON.stringify([ref.rootID, ref.artifactID]);
}

function selectedAgents({ entryBindings, selectedBindings }: AgentSkillSelectionInputs): SelectedAgent[] {
	const agents = new Map<string, SelectedAgent>();

	for (const binding of entryBindings ?? []) {
		if (binding.targetFamily !== WorkflowBindingTargetFamily.Agent) {
			continue;
		}

		const explicit = selectedBindings?.[binding.key];
		const effective = binding.effective ?? binding.default;
		const ref = explicit ?? effective?.selection;
		if (!ref) {
			continue;
		}

		const option = [binding.effective, binding.default, ...binding.options].find(
			candidate => candidate && artifactKey(candidate.selection) === artifactKey(ref)
		);
		agents.set(artifactKey(ref), {
			ref: { rootID: ref.rootID, artifactID: ref.artifactID },
			displayName: option?.displayName?.trim() || binding.displayName || 'Selected agent',
		});
	}

	return [...agents.values()].toSorted((left, right) => artifactKey(left.ref).localeCompare(artifactKey(right.ref)));
}

export function useAgentSkillContext(draft: Pick<WorkflowSessionDraft, 'entry' | 'selection'>): {
	skills: ComposerAgentSkillContext[];
	loading: boolean;
	error?: string;
} {
	const entryBindings = draft.entry?.bindings;
	const selectedBindings = draft.selection?.bindings;
	const requestJSON = useMemo(
		() => JSON.stringify(selectedAgents({ entryBindings, selectedBindings })),
		[entryBindings, selectedBindings]
	);
	const requestAgents = useMemo(() => JSON.parse(requestJSON) as SelectedAgent[], [requestJSON]);
	const [result, setResult] = useState<AgentSkillResult>();

	useEffect(() => {
		if (requestAgents.length === 0) {
			return;
		}

		let active = true;

		void Promise.allSettled(
			requestAgents.map(async agent => ({
				agent,
				resolution: await agentAppAPI.resolveAgent(agent.ref),
			}))
		).then(results => {
			if (!active) {
				return;
			}

			const skills = new Map<string, ComposerAgentSkillContext>();
			let failed = false;

			for (const resolved of results) {
				if (resolved.status === 'rejected') {
					failed = true;
					continue;
				}

				const { agent, resolution } = resolved.value;
				for (const occurrence of resolution.capabilities.occurrences) {
					if (
						occurrence.type !== 'skill' ||
						occurrence.target?.form !== CapabilityTargetForm.Artifact ||
						!occurrence.target.artifact
					) {
						continue;
					}

					const skill: ArtifactRef = {
						rootID: occurrence.target.artifact.rootID,
						artifactID: occurrence.target.artifact.artifactID,
					};
					const key = JSON.stringify([artifactKey(agent.ref), artifactKey(skill)]);
					const available = occurrence.status === CapabilityResolutionStatus.Available;
					skills.set(key, {
						key,
						agent: agent.ref,
						agentDisplayName: agent.displayName,
						skill,
						skillDisplayName: occurrence.name?.trim() || 'Agent skill',
						available,
						...(available
							? {}
							: {
									unavailableReason:
										occurrence.message?.trim() || 'This skill is not currently available from the selected agent.',
								}),
					});
				}
			}

			setResult({
				key: requestJSON,
				skills: [...skills.values()].toSorted(
					(left, right) =>
						left.agentDisplayName.localeCompare(right.agentDisplayName) ||
						left.skillDisplayName.localeCompare(right.skillDisplayName)
				),
				...(failed
					? {
							error: 'Some skills included by the selected agent could not be listed.',
						}
					: {}),
			});
		});

		return () => {
			active = false;
		};
	}, [requestAgents, requestJSON]);

	if (requestAgents.length === 0) {
		return { skills: [], loading: false };
	}
	if (result?.key !== requestJSON) {
		return { skills: [], loading: true };
	}

	return {
		skills: result.skills,
		loading: false,
		error: result.error,
	};
}
