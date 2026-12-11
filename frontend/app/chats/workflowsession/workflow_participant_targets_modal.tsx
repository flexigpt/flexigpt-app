import { useState } from 'react';

import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { WorkflowEntryParticipant, WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { artifactRefKey } from '@/spec/artifact';
import { WorkflowParticipantKind } from '@/spec/session/workflow_base';

import { omitManyKeys } from '@/lib/obj_utils';

import type { AgentCatalogOption } from '@/apis/agent_management';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';

interface WorkflowParticipantTargetsModalProps {
	isOpen: boolean;
	draft: WorkflowSessionDraft;
	agents: AgentCatalogOption[];
	models: UIModelOption[];
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	onClose: () => void;
}

interface ParticipantTargetOption {
	key: string;
	label: string;
	selection: SessionArtifactSelection;
	available: boolean;
	description?: string;
}

function agentTargetOptions(agents: AgentCatalogOption[]): ParticipantTargetOption[] {
	return agents.map(option => ({
		key: artifactRefKey(option.ref),
		label: option.displayName || 'Agent',
		selection: {
			...option.ref,
			expectedRevision: option.agent.revision,
			...(option.agent.definitionDigest ? { expectedDigest: option.agent.definitionDigest } : {}),
		},
		available: option.isSelectable,
		description: option.availabilityReason ?? option.description,
	}));
}

function modelTargetOptions(models: UIModelOption[]): ParticipantTargetOption[] {
	return models.flatMap(option =>
		option.model
			? [
					{
						key: artifactRefKey(option.model),
						label: `${option.modelDisplayName || 'Model'} · ${option.providerDisplayName || 'Provider'}`,
						selection: {
							...option.model,
							...(option.modelArtifactRevision === undefined ? {} : { expectedRevision: option.modelArtifactRevision }),
							...(option.modelDefinitionDigest ? { expectedDigest: option.modelDefinitionDigest } : {}),
						},
						available: true,
					},
				]
			: []
	);
}

function editableParticipants(draft: WorkflowSessionDraft): WorkflowEntryParticipant[] {
	return (
		draft.entry?.participants.filter(
			participant =>
				participant.replaceable &&
				(participant.kind === WorkflowParticipantKind.Model ||
					(participant.kind === WorkflowParticipantKind.Agent && participant.key !== draft.agentBinding?.key))
		) ?? []
	);
}

export function WorkflowParticipantTargetsModal({
	isOpen,
	draft,
	agents,
	models,
	onSelectWorkflow,
	onClose,
}: WorkflowParticipantTargetsModalProps) {
	const [changingKey, setChangingKey] = useState<string>();
	const participants = editableParticipants(draft);
	const selection = draft.selection;

	if (!isOpen || !selection) {
		return null;
	}

	const agentOptions = agentTargetOptions(agents);
	const modelOptions = modelTargetOptions(models);

	const selectTarget = async (participant: WorkflowEntryParticipant, option?: ParticipantTargetOption) => {
		if (changingKey !== undefined) {
			return;
		}

		const bindings = option
			? {
					...selection.bindings,
					[participant.key]: option.selection,
				}
			: omitManyKeys(selection.bindings ?? {}, [participant.key]);
		const next: WorkflowSelectionRequest = {
			workflow: selection.workflow,
			...(Object.keys(bindings).length > 0 ? { bindings } : {}),
		};

		setChangingKey(participant.key);
		try {
			const accepted = onSelectWorkflow ? await onSelectWorkflow(next) : true;
			if (accepted) {
				draft.selectWorkflow(next);
			}
		} finally {
			setChangingKey(undefined);
		}
	};

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Participant targets"
					description="Selections apply to future admissions. Accepted work keeps its original targets."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					<p className="text-base-content/70 text-xs">
						Each selection replaces its named callable binding. Workflow selection restores the declared target. Shared
						composer settings remain separate from these target choices.
					</p>

					{participants.map(participant => {
						const options = participant.kind === WorkflowParticipantKind.Agent ? agentOptions : modelOptions;
						const selected = selection.bindings?.[participant.key];
						const selectedKey = selected ? artifactRefKey(selected) : '';
						const selectedOption = options.find(option => option.key === selectedKey);
						const unavailableSelection = selected !== undefined && !selectedOption;

						return (
							<section key={participant.key} className="border-base-content/10 bg-base-100 rounded-xl border p-3">
								<label className="block">
									<span className="block text-sm font-medium">{participant.displayName || 'Participant'}</span>
									{participant.description ? (
										<span className="text-base-content/70 mt-1 block text-xs">{participant.description}</span>
									) : null}

									<select
										className="select mt-3 w-full rounded-xl"
										value={selectedKey}
										disabled={changingKey !== undefined}
										onChange={event => {
											const key = event.currentTarget.value;
											const option = options.find(candidate => candidate.key === key);
											void selectTarget(participant, option);
										}}
									>
										<option value="">Workflow selection</option>
										{unavailableSelection ? (
											<option value={selectedKey} disabled>
												Unavailable saved selection
											</option>
										) : null}
										{options.map(option => (
											<option key={option.key} value={option.key} disabled={!option.available}>
												{option.label}
												{option.available ? '' : ' (unavailable)'}
											</option>
										))}
									</select>
								</label>

								<div className="text-base-content/60 mt-2 text-xs">
									{selected ? 'Explicit participant override' : 'Inherited from the Workflow'}
								</div>
								{selectedOption?.description ? (
									<p className="text-base-content/70 mt-1 text-xs">{selectedOption.description}</p>
								) : null}
								{changingKey === participant.key ? (
									<output className="text-info mt-2 block text-xs">Applying selection…</output>
								) : null}
							</section>
						);
					})}
				</div>

				<ModalActions>
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
