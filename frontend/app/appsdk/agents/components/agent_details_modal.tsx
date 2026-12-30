import { useCallback } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import { agentAppAPI } from '@/appsdk/app/spec/appapi';
import { throwIfAborted } from '@/appsdk/app/lib/async_utils';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { ModalSection } from '@/appsdk/app/components/modal/modal_section';
import { DetailsModal } from '@/appsdk/app/components/patterns/details_modal';
import { InfoGrid } from '@/appsdk/app/components/patterns/info_grid';
import { InfoRow } from '@/appsdk/app/components/patterns/info_row';
import { Loader } from '@/appsdk/app/components/patterns/loader';
import { ResourceError } from '@/appsdk/app/components/patterns/resource_error';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { AgentCapabilityOccurrence, AgentResolution, AgentView } from '@/appsdk/agents/spec/agent';
import { loadAgentArtifactSource } from '@/appsdk/agents/lib/agent_artifact_source';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { CapabilityResolutionStatus } from '@/appsdk/artifacts/spec/artifact';
import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';

interface AgentDetailsModalProps {
	isOpen: boolean;
	agent: ArtifactRef | null;
	displayName?: string;
	description?: string;
	onClose: () => void;
}

interface AgentDetailsData {
	agent: AgentView;
	resolution?: AgentResolution;
	resolutionError?: string;
}

function agentDisplayName(agent: AgentView): string {
	return agent.displayName.trim() || agent.name.trim() || 'Agent';
}

function capabilityTone(status: CapabilityResolutionStatus): 'success' | 'warning' | 'error' {
	switch (status) {
		case CapabilityResolutionStatus.Available:
			return 'success';

		case CapabilityResolutionStatus.Ambiguous:
			return 'warning';

		case CapabilityResolutionStatus.Unavailable:
			return 'error';
	}
}

function capabilityLabel(occurrence: AgentCapabilityOccurrence): string {
	return occurrence.name?.trim() || `Unnamed ${occurrence.type}`;
}

function AgentCapabilityList({ occurrences }: { occurrences: AgentCapabilityOccurrence[] }) {
	if (occurrences.length === 0) {
		return <p className="text-base-content/60 text-sm">This Agent has no declared contributions.</p>;
	}

	return (
		<div className="space-y-2">
			{occurrences.map(occurrence => (
				<div key={occurrence.path} className="border-base-content/10 bg-base-100 rounded-xl border p-3">
					<div className="flex flex-wrap items-center gap-2">
						<span className="min-w-0 grow text-sm font-medium">{capabilityLabel(occurrence)}</span>
						<StatusBadge tone={capabilityTone(occurrence.status)}>{occurrence.status}</StatusBadge>
						{occurrence.required ? <StatusBadge>Required</StatusBadge> : null}
					</div>

					<div className="text-base-content/60 mt-1 text-xs">{occurrence.type}</div>

					{occurrence.message ? (
						<p className="text-warning mt-2 text-xs wrap-break-word">{occurrence.message}</p>
					) : null}
				</div>
			))}
		</div>
	);
}

function AgentDetailsModalContent({
	agentRef,
	fallbackDisplayName,
	fallbackDescription,
	onClose,
}: {
	agentRef: ArtifactRef;
	fallbackDisplayName?: string;
	fallbackDescription?: string;
	onClose: () => void;
}) {
	const load = useCallback(
		async (signal: AbortSignal): Promise<AgentDetailsData> => {
			const [agentResult, resolutionResult] = await Promise.allSettled([
				agentAppAPI.getAgent(agentRef),
				agentAppAPI.resolveAgent(agentRef),
			]);

			throwIfAborted(signal);

			if (agentResult.status !== 'fulfilled') {
				throw agentResult.reason;
			}

			return {
				agent: agentResult.value,
				...(resolutionResult.status === 'fulfilled'
					? { resolution: resolutionResult.value }
					: {
							resolutionError: getErrorMessage(resolutionResult.reason, 'Agent contributions could not be resolved.'),
						}),
			};
		},
		[agentRef]
	);

	const { data, error, isLoading, isRefreshing, reloadOrThrow } = useAsyncResource(load, {
		initialData: null as AgentDetailsData | null,
	});

	const title = data ? agentDisplayName(data.agent) : fallbackDisplayName || 'Agent';
	const description = data?.agent.description || fallbackDescription;
	const modalKey = `agent:${agentRef.rootID}:${agentRef.artifactID}:${data?.agent.revision ?? 'current'}`;

	return (
		<DetailsModal isOpen onClose={onClose} title={title} description={description} modalKey={modalKey}>
			{error ? (
				<ResourceError
					title="Agent details could not be loaded"
					error={error}
					isRetrying={isRefreshing}
					onRetry={reloadOrThrow}
				/>
			) : null}

			{isLoading && !data ? <Loader text="Loading Agent details..." /> : null}

			{data ? (
				<>
					<ModalSection title="Agent metadata">
						<InfoGrid>
							<InfoRow label="Managed">{data.agent.managed ? 'Yes' : 'No'}</InfoRow>
							<InfoRow label="Built-in">{data.agent.builtIn ? 'Yes' : 'No'}</InfoRow>
							<InfoRow label="Enabled">{data.agent.enabled ? 'Yes' : 'No'}</InfoRow>
							<InfoRow label="State">{data.agent.state}</InfoRow>
							<InfoRow label="Description">
								<span className="whitespace-pre-wrap">{data.agent.description || '—'}</span>
							</InfoRow>
						</InfoGrid>
					</ModalSection>

					<ViewArtifactSource
						label="agent source"
						load={() => loadAgentArtifactSource(agentRef)}
						note="The extension follows the Agent source format supplied by the application Agent API."
					/>

					<ModalSection
						title="Agent contributions"
						description="These are current read-only resolution facts. Workflow or Session admission resolves contributions again."
					>
						{data.resolutionError ? (
							<div className="alert alert-warning rounded-xl text-sm">
								<LuCircleAlert size={14} />
								<span>{data.resolutionError}</span>
							</div>
						) : null}

						{data.resolution ? (
							<>
								<p className="text-base-content/60 mb-3 text-xs">
									{data.resolution.capabilities.complete
										? 'All required contributions currently resolve.'
										: 'Some contributions are unavailable or ambiguous.'}
								</p>

								<AgentCapabilityList occurrences={data.resolution.capabilities.occurrences} />
							</>
						) : null}
					</ModalSection>
				</>
			) : null}
		</DetailsModal>
	);
}

export function AgentDetailsModal({ isOpen, agent, displayName, description, onClose }: AgentDetailsModalProps) {
	if (!isOpen || !agent) {
		return null;
	}

	return (
		<AgentDetailsModalContent
			key={`${agent.rootID}:${agent.artifactID}`}
			agentRef={agent}
			fallbackDisplayName={displayName}
			fallbackDescription={description}
			onClose={onClose}
		/>
	);
}
