import { useCallback } from 'react';

import { throwIfAborted } from '@/appsdk/app/lib/async_utils';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { DetailsModal } from '@/appsdk/app/components/patterns/details_modal';
import { InfoGrid } from '@/appsdk/app/components/patterns/info_grid';
import { InfoRow } from '@/appsdk/app/components/patterns/info_row';
import { ResourceError } from '@/appsdk/app/components/patterns/resource_error';

import { JSONArtifactSource } from '@/appsdk/artifacts/components/json_artifact_source';

import type { ToolView } from '@/appsdk/tools/spec/tool';

import { toolManagementAPI } from '@/managementsdk/app/spec/managementapi';

import type { ToolDetailsSubject } from '@/tools/tool_details_subject';
import type { ToolSchemaKind } from '@/tools/tool_schema_source';
import { getToolSchema, toolSchemaFileName } from '@/tools/tool_schema_source';

interface ToolDetailsModalProps {
	isOpen: boolean;
	subject: ToolDetailsSubject | null;
	onClose: () => void;
}

function ToolSchemaSection({ tool, kind }: { tool: ToolView; kind: ToolSchemaKind }) {
	const schema = getToolSchema(tool, kind);
	const label = kind === 'input' ? 'input schema JSON' : 'output schema JSON';

	if (schema === undefined) {
		return (
			<p className="text-base-content/60 text-sm">
				This tool does not declare an {kind === 'input' ? 'input' : 'output'} schema.
			</p>
		);
	}
	return (
		<JSONArtifactSource
			label={label}
			fileName={toolSchemaFileName(tool, kind)}
			load={async () => schema}
			note={`This is the shareable ${kind} schema. Runtime and management metadata are not included.`}
		/>
	);
}

function ToolDetailsModalContent({ subject, onClose }: { subject: ToolDetailsSubject; onClose: () => void }) {
	const loadTool = useCallback(
		async (signal: AbortSignal): Promise<ToolView> => {
			const value = await toolManagementAPI.getTool(subject.ref);
			throwIfAborted(signal);
			return value;
		},
		[subject]
	);

	const {
		data: tool,
		error,
		isLoading,
		isRefreshing,
		reloadOrThrow,
	} = useAsyncResource(loadTool, {
		initialData: null as ToolView | null,
	});

	return (
		<DetailsModal
			isOpen={true}
			onClose={onClose}
			title={tool?.displayName || subject.displayName || subject.name || 'Tool'}
			description={tool?.description || subject.description}
			modalKey={`tool:${subject.ref.rootID}:${subject.ref.artifactID}:${subject.revision ?? 'current'}`}
		>
			{error ? (
				<ResourceError
					title="Tool source could not be loaded"
					error={error}
					isRetrying={isRefreshing}
					onRetry={reloadOrThrow}
				/>
			) : null}

			{isLoading && !tool ? <p className="text-base-content/60 text-sm">Loading tool schemas...</p> : null}

			{tool ? (
				<>
					<InfoGrid>
						<InfoRow label="Tool name">{tool.name}</InfoRow>
						<InfoRow label="Description">{tool.description || ''}</InfoRow>
					</InfoGrid>

					<ToolSchemaSection tool={tool} kind="input" />
					<ToolSchemaSection tool={tool} kind="output" />
				</>
			) : null}
		</DetailsModal>
	);
}

export function ToolDetailsModal({ isOpen, subject, onClose }: ToolDetailsModalProps) {
	if (!isOpen || !subject) {
		return null;
	}

	return (
		<ToolDetailsModalContent
			key={`${subject.ref.rootID}:${subject.ref.artifactID}:${subject.revision ?? 'current'}`}
			subject={subject}
			onClose={onClose}
		/>
	);
}
