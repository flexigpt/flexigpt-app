import { useCallback } from 'react';

import type { ToolView } from '@/appsdk/tools/spec/tool';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { throwIfAborted } from '@/appsdk/app/lib/async_utils';

import { ManagementDetailsModal } from '@/managementsdk/app/components/managementui/management_details_modal';
import { ManagementInfoGrid } from '@/managementsdk/app/components/managementui/management_info_grid';
import { ManagementInfoRow } from '@/managementsdk/app/components/managementui/management_info_row';
import { ManagementJSONSource } from '@/managementsdk/app/components/managementui/management_json_source';
import { ManagementResourceError } from '@/managementsdk/app/components/managementui/management_resource_error';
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
		<ManagementJSONSource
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
		<ManagementDetailsModal
			isOpen={true}
			onClose={onClose}
			title={tool?.displayName || subject.displayName || subject.name || 'Tool'}
			description={tool?.description || subject.description}
			modalKey={`tool:${subject.ref.rootID}:${subject.ref.artifactID}:${subject.revision ?? 'current'}`}
		>
			{error ? (
				<ManagementResourceError
					title="Tool source could not be loaded"
					error={error}
					isRetrying={isRefreshing}
					onRetry={reloadOrThrow}
				/>
			) : null}

			{isLoading && !tool ? <p className="text-base-content/60 text-sm">Loading tool schemas...</p> : null}

			{tool ? (
				<>
					<ManagementInfoGrid>
						<ManagementInfoRow label="Tool name">{tool.name}</ManagementInfoRow>
						<ManagementInfoRow label="Description">{tool.description || ''}</ManagementInfoRow>
					</ManagementInfoGrid>

					<ToolSchemaSection tool={tool} kind="input" />
					<ToolSchemaSection tool={tool} kind="output" />
				</>
			) : null}
		</ManagementDetailsModal>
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
