import { useEffect, useMemo, useRef, useState } from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import { CapabilityResolutionStatus, CapabilityTargetForm } from '@/spec/artifact';
import { WorkflowBindingTargetFamily } from '@/spec/session/workflow_base';

import { agentManagementAPI } from '@/apis/baseapi';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';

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

interface AgentSkillState {
	key: string;
	skills: ComposerAgentSkillContext[];
	loading: boolean;
	error?: string;
}

function artifactKey(ref: ArtifactRef): string {
	return `${ref.rootID}:${ref.artifactID}`;
}

function artifactRefFromUnknown(value: unknown): ArtifactRef | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}

	const candidate = value as { rootID?: unknown; artifactID?: unknown };

	if (typeof candidate.rootID !== 'string' || typeof candidate.artifactID !== 'string') {
		return undefined;
	}

	return {
		rootID: candidate.rootID,
		artifactID: candidate.artifactID,
	};
}

function optionSelection(value: unknown): ArtifactRef | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}

	return artifactRefFromUnknown((value as { selection?: unknown }).selection);
}

function textValue(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function selectedAgentsForDraft(draft: Pick<WorkflowSessionDraft, 'entry' | 'selection'>): SelectedAgent[] {
	const selected = new Map<string, SelectedAgent>();

	for (const binding of draft.entry?.bindings ?? []) {
		if (binding.targetFamily !== WorkflowBindingTargetFamily.Agent) {
			continue;
		}

		const ref =
			artifactRefFromUnknown(draft.selection?.bindings?.[binding.key]) ??
			optionSelection(binding.effective) ??
			optionSelection(binding.default);

		if (!ref) {
			continue;
		}

		const matchingOption = [binding.effective, binding.default, ...binding.options].find(option => {
			const optionRef = optionSelection(option);
			return optionRef !== undefined && artifactKey(optionRef) === artifactKey(ref);
		});

		selected.set(artifactKey(ref), {
			ref,
			displayName:
				textValue((matchingOption as { displayName?: unknown } | undefined)?.displayName) ??
				textValue(binding.displayName) ??
				'Selected agent',
		});
	}

	return [...selected.values()];
}

export function useAgentSkillContext(draft: Pick<WorkflowSessionDraft, 'entry' | 'selection'>): {
	skills: ComposerAgentSkillContext[];
	loading: boolean;
	error?: string;
} {
	const agents = useMemo(() => selectedAgentsForDraft(draft), [draft]);
	const key = useMemo(
		() =>
			agents
				.map(agent => artifactKey(agent.ref))
				.toSorted()
				.join('\u0001'),
		[agents]
	);
	const agentsRef = useRef(agents);
	// oxlint-disable-next-line react/refs
	agentsRef.current = agents;
	const cacheRef = useRef(new Map<string, ComposerAgentSkillContext[]>());
	const [state, setState] = useState<AgentSkillState>({
		key: '',
		skills: [],
		loading: false,
	});

	useEffect(() => {
		let active = true;

		if (!key) {
			// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setState(current =>
				current.key === '' && current.skills.length === 0 && !current.loading && current.error === undefined
					? current
					: {
							key: '',
							skills: [],
							loading: false,
						}
			);
			return () => {
				active = false;
			};
		}

		const cached = cacheRef.current.get(key);
		if (cached) {
			setState(current =>
				current.key === key && current.skills === cached && !current.loading && current.error === undefined
					? current
					: {
							key,
							skills: cached,
							loading: false,
						}
			);
			return () => {
				active = false;
			};
		}

		const selectedAgents = agentsRef.current;
		setState(current => ({
			key,
			skills: current.key === key ? current.skills : [],
			loading: true,
		}));

		void Promise.allSettled(
			selectedAgents.map(async agent => ({
				agent,
				resolution: await agentManagementAPI.resolveAgent(agent.ref),
			}))
		).then(results => {
			if (!active) {
				return;
			}

			let failedCount = 0;
			const byKey = new Map<string, ComposerAgentSkillContext>();

			for (const result of results) {
				if (result.status === 'rejected') {
					failedCount += 1;
					continue;
				}

				for (const occurrence of result.value.resolution.capabilities.occurrences) {
					if (
						occurrence.type !== 'skill' ||
						occurrence.target?.form !== CapabilityTargetForm.Artifact ||
						!occurrence.target.artifact
					) {
						continue;
					}

					const skill = {
						rootID: occurrence.target.artifact.rootID,
						artifactID: occurrence.target.artifact.artifactID,
					};
					const available = occurrence.status === CapabilityResolutionStatus.Available;
					const item: ComposerAgentSkillContext = {
						key: `${artifactKey(result.value.agent.ref)}\u0000${artifactKey(skill)}`,
						agent: result.value.agent.ref,
						agentDisplayName: result.value.agent.displayName,
						skill,
						skillDisplayName: textValue(occurrence.name) ?? 'Agent skill',
						available,
						...(available
							? {}
							: {
									unavailableReason:
										textValue(occurrence.message) ?? 'This skill is not currently available from the selected agent.',
								}),
					};

					byKey.set(item.key, item);
				}
			}

			const skills = [...byKey.values()].toSorted((left, right) => {
				return (
					left.agentDisplayName.localeCompare(right.agentDisplayName, undefined, { sensitivity: 'base' }) ||
					left.skillDisplayName.localeCompare(right.skillDisplayName, undefined, { sensitivity: 'base' })
				);
			});

			cacheRef.current.set(key, skills);
			setState({
				key,
				skills,
				loading: false,
				...(failedCount > 0 ? { error: 'Some skills included by the selected agent could not be listed.' } : {}),
			});
		});

		return () => {
			active = false;
		};
	}, [key]);

	if (state.key !== key) {
		return {
			skills: [],
			loading: Boolean(key),
		};
	}

	return {
		skills: state.skills,
		loading: state.loading,
		error: state.error,
	};
}
