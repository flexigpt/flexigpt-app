import { useEffect, useMemo, useState } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { ModalSection } from '@/appsdk/app/components/modal/modal_section';
import { InfoGrid } from '@/appsdk/app/components/patterns/info_grid';
import { InfoRow } from '@/appsdk/app/components/patterns/info_row';

import type { AgentMCPSetupDescriptor, AgentResolution, AgentView } from '@/appsdk/agents/spec/agent';
import { loadAgentArtifactSource } from '@/appsdk/agents/lib/agent_artifact_source';

import { CapabilityResolutionStatus, CapabilityTargetForm } from '@/appsdk/artifacts/spec/artifact';
import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';

import { agentManagementAPI } from '@/managementsdk/app/spec/managementapi';

import { AgentDeclarations } from '@/agents/agent_declarations';
import { MCPInstallationSetupModal } from '@/mcpservers/mcp_installation_setup_modal';

interface AgentManagementDetailsModalProps {
	isOpen: boolean;
	agent: AgentView | null;
	onClose: () => void;
}

interface AgentManagementDetailsModalContentProps {
	agent: AgentView;
	onClose: () => void;
}

function AgentSourceDisclosure({ agentRef }: { agentRef: AgentView['ref'] }) {
	return (
		<ViewArtifactSource
			label="agent source"
			load={() => loadAgentArtifactSource(agentRef)}
			note="The extension follows the Agent source format supplied by the exporter."
		/>
	);
}

function AgentManagementDetailsModalContent({ agent, onClose }: AgentManagementDetailsModalContentProps) {
	const [resolution, setResolution] = useState<AgentResolution | null>(null);
	const [resolutionError, setResolutionError] = useState('');
	const [setupDescriptor, setSetupDescriptor] = useState<AgentMCPSetupDescriptor | null>(null);

	const agentRef = useMemo(() => agent.ref, [agent]);
	const displayName = agent.displayName || agent.name;

	useEffect(() => {
		let cancelled = false;

		void agentManagementAPI
			.resolveAgent(agentRef)
			.then(value => {
				if (!cancelled) {
					setResolution(value);
					setResolutionError('');
				}
			})
			.catch((error: unknown) => {
				if (!cancelled) {
					setResolutionError(getErrorMessage(error, 'Agent declarations could not be resolved.'));
				}
			});

		return () => {
			cancelled = true;
		};
	}, [agent, agentRef]);

	return (
		<>
			<ModalPanelLayout width="wide">
				<ModalHeader title={displayName} onClose={onClose} />

				<ModalBodyLayout>
					<div className="space-y-5 pb-1">
						<ModalSection title="Agent metadata">
							<InfoGrid>
								<InfoRow label="Managed">{agent.managed ? 'Yes' : 'No'}</InfoRow>
								<InfoRow label="Built-in">{agent.builtIn ? 'Yes' : 'No'}</InfoRow>
								<InfoRow label="Enabled">{agent.enabled ? 'Yes' : 'No'}</InfoRow>
								<InfoRow label="State">{agent.state}</InfoRow>
								<InfoRow label="Description">
									<span className="whitespace-pre-wrap">{agent.description || '—'}</span>
								</InfoRow>
							</InfoGrid>
						</ModalSection>
						<AgentSourceDisclosure agentRef={agentRef} />
						<ModalSection
							title="Agent contributions"
							description="Declarations grouped by purpose, with their current resolution status. Final Run preparation resolves them again."
						>
							{resolutionError ? (
								<div className="alert alert-warning rounded-2xl text-sm" role="alert">
									<LuCircleAlert size={16} />
									<span>{resolutionError}</span>
								</div>
							) : null}

							{!resolution && !resolutionError ? (
								<div className="text-base-content/70 text-sm">Resolving Agent declarations...</div>
							) : null}

							{resolution ? (
								<div className="space-y-4">
									<p className="text-base-content/70 text-xs">
										{resolution.capabilities.complete
											? 'All required declarations currently resolve.'
											: 'Some declarations are unavailable or ambiguous.'}
									</p>

									<AgentDeclarations
										occurrences={resolution.capabilities.occurrences}
										onSetup={occurrence => {
											setSetupDescriptor({
												occurrencePath: occurrence.path,
												name: occurrence.name || 'MCP server',
												artifact:
													occurrence.status === CapabilityResolutionStatus.Available &&
													occurrence.target?.form === CapabilityTargetForm.Artifact
														? occurrence.target.artifact
														: undefined,
											});
										}}
									/>
								</div>
							) : null}
						</ModalSection>
					</div>
				</ModalBodyLayout>

				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose}>
						Close
					</button>
				</ModalActions>
			</ModalPanelLayout>

			<MCPInstallationSetupModal
				isOpen={setupDescriptor !== null}
				artifact={setupDescriptor?.artifact ?? null}
				displayName={setupDescriptor?.name || 'MCP server'}
				onClose={() => {
					setSetupDescriptor(null);
				}}
			/>
		</>
	);
}

export function AgentManagementDetailsModal({ isOpen, agent, onClose }: AgentManagementDetailsModalProps) {
	if (!isOpen || !agent) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen={isOpen} onClose={onClose}>
			<AgentManagementDetailsModalContent
				key={`${agent.ref.rootID}:${agent.ref.artifactID}:${agent.revision}`}
				agent={agent}
				onClose={onClose}
			/>
		</ModalDialogLayout>
	);
}
