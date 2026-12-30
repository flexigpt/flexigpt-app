import { useCallback } from 'react';

import { mcpAppAPI, textAppAPI } from '@/appsdk/app/spec/appapi';
import { throwIfAborted } from '@/appsdk/app/lib/async_utils';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { DetailsModal } from '@/appsdk/app/components/patterns/details_modal';
import { Loader } from '@/appsdk/app/components/patterns/loader';
import { ResourceError } from '@/appsdk/app/components/patterns/resource_error';

import { AgentDetailsModal } from '@/appsdk/agents/components/agent_details_modal';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';

import type { MCPComposerServerMatch } from '@/appsdk/mcps/spec/mcp_app_interface';
import { MCPServerDetailsModal } from '@/appsdk/mcps/components/mcp_server_details_modal';

import { skillDetailsSubjectFromReference } from '@/appsdk/skills/lib/skill_details_subject';
import { SkillDetailsModal } from '@/appsdk/skills/components/skill_details_modal';

type WorkspaceContributionSourceKind = 'text' | 'skill' | 'mcp' | 'agent' | 'unsupported';

export interface WorkspaceContributionSourceSubject {
	kind: WorkspaceContributionSourceKind;
	artifact: ArtifactRef;
	title: string;
	description?: string;
}

interface WorkspaceContributionDetailsModalProps {
	isOpen: boolean;
	subject: WorkspaceContributionSourceSubject | null;
	onClose: () => void;
}

function TextContributionDetails({
	subject,
	onClose,
}: {
	subject: WorkspaceContributionSourceSubject;
	onClose: () => void;
}) {
	const modalKey = `workspace-contribution:text:${subject.artifact.rootID}:${subject.artifact.artifactID}`;

	return (
		<DetailsModal isOpen onClose={onClose} title={subject.title} description={subject.description} modalKey={modalKey}>
			<ViewArtifactSource
				label="repository text"
				load={async () => {
					const text = await textAppAPI.materializeText(subject.artifact);

					return {
						data: text,
						text: text.content,
						fileName: 'workspace-text.txt',
						extension: 'txt',
					};
				}}
			/>
		</DetailsModal>
	);
}

function MCPContributionDetails({
	subject,
	onClose,
}: {
	subject: WorkspaceContributionSourceSubject;
	onClose: () => void;
}) {
	const load = useCallback(
		async (signal: AbortSignal): Promise<MCPComposerServerMatch> => {
			const match = await mcpAppAPI.findComposerServerByArtifact({
				rootID: subject.artifact.rootID,
				artifactID: subject.artifact.artifactID,
			});

			throwIfAborted(signal);

			if (!match) {
				throw new Error('This Workspace MCP server is no longer available to this application.');
			}

			return match;
		},
		[subject.artifact.artifactID, subject.artifact.rootID]
	);

	const {
		data: match,
		error,
		isLoading,
		isRefreshing,
		reloadOrThrow,
	} = useAsyncResource(load, {
		initialData: null as MCPComposerServerMatch | null,
	});

	if (match) {
		return (
			<MCPServerDetailsModal
				isOpen
				plugin={match.plugin}
				server={match.server}
				runtime={match.server.runtime}
				authHealth={match.server.authHealth}
				onClose={onClose}
			/>
		);
	}

	return (
		<DetailsModal
			isOpen
			onClose={onClose}
			title={subject.title}
			description={subject.description}
			modalKey={`workspace-contribution:mcp:${subject.artifact.rootID}:${subject.artifact.artifactID}`}
		>
			{error ? (
				<ResourceError
					title="MCP server details could not be loaded"
					error={error}
					isRetrying={isRefreshing}
					onRetry={reloadOrThrow}
				/>
			) : isLoading ? (
				<Loader text="Loading MCP server details..." />
			) : null}
		</DetailsModal>
	);
}

function UnsupportedContributionDetails({
	subject,
	onClose,
}: {
	subject: WorkspaceContributionSourceSubject;
	onClose: () => void;
}) {
	return (
		<DetailsModal
			isOpen
			onClose={onClose}
			title={subject.title}
			description={subject.description}
			modalKey={`workspace-contribution:unsupported:${subject.artifact.rootID}:${subject.artifact.artifactID}`}
		>
			<p className="text-base-content/60 text-sm">
				A read-only detail view is not exposed for this Workspace contribution by the current application API.
			</p>
		</DetailsModal>
	);
}

export function WorkspaceContributionDetailsModal({
	isOpen,
	subject,
	onClose,
}: WorkspaceContributionDetailsModalProps) {
	if (!isOpen || !subject) {
		return null;
	}

	switch (subject.kind) {
		case 'text':
			return <TextContributionDetails subject={subject} onClose={onClose} />;

		case 'skill':
			return (
				<SkillDetailsModal
					isOpen
					skill={skillDetailsSubjectFromReference(subject.artifact, {
						displayName: subject.title,
						description: subject.description,
						sourceLabel: 'Workspace',
					})}
					showPreview
					onClose={onClose}
				/>
			);

		case 'mcp':
			return <MCPContributionDetails subject={subject} onClose={onClose} />;

		case 'agent':
			return (
				<AgentDetailsModal
					isOpen
					agent={subject.artifact}
					displayName={subject.title}
					description={subject.description}
					onClose={onClose}
				/>
			);
		case 'unsupported':
			return <UnsupportedContributionDetails subject={subject} onClose={onClose} />;
	}
}
