import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import { sameArtifactRef } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { WorkflowSelectionRequest } from '@/appsdk/sessions/spec/workflow_base';
import { WorkflowEntryPresentationMode } from '@/appsdk/sessions/spec/workflow';
import { WorkflowOptionAvailability } from '@/appsdk/sessions/spec/workflow_base';
import { workflowDataForSubmission } from '@/appsdk/sessions/components/workflowcomposer/workflow_input';

export async function resolveOrdinaryMessageEntry(sessionID: string) {
	const description = await workflowSessionAppAPI.getWorkflowEntryDescription({
		sessionID,
	});

	const ordinary = description.presentation.messageWorkflow;

	if (ordinary.availability !== WorkflowOptionAvailability.Available) {
		throw new Error(ordinary.availabilityReason || 'The ordinary message workflow is unavailable.');
	}

	const selection: WorkflowSelectionRequest = {
		workflow: structuredClone(ordinary.workflow),
	};

	const ordinaryMode = WorkflowEntryPresentationMode.WorkflowEntryPresentationModeOrdinaryMessage;

	const entry =
		description.presentation.mode === ordinaryMode && sameArtifactRef(description.workflow.workflow, ordinary.workflow)
			? description
			: await workflowSessionAppAPI.getWorkflowEntryDescription({
					sessionID,
					selection,
				});

	if (
		entry.presentation.mode !== ordinaryMode ||
		entry.workflow.availability !== WorkflowOptionAvailability.Available ||
		!sameArtifactRef(entry.workflow.workflow, ordinary.workflow)
	) {
		throw new Error('This application requires an available ordinary message workflow.');
	}

	return {
		entry,
		selection,
		dataForText: (text?: string): unknown => {
			return workflowDataForSubmission(entry.input, entry.input?.defaultValue, text);
		},
	};
}
