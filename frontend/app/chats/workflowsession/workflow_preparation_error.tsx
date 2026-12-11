import type { WorkflowPreparationSummary } from '@/spec/session/workflow_base';
import { WorkflowPreparationSeverity } from '@/spec/session/workflow_base';

export class WorkflowSessionPreparationError extends Error {
	readonly summary: WorkflowPreparationSummary;

	constructor(summary: WorkflowPreparationSummary) {
		super(
			summary.diagnostics?.find(diagnostic => diagnostic.severity === WorkflowPreparationSeverity.Error)?.message ||
				summary.diagnostics?.[0]?.message ||
				'The Workflow submission needs correction.'
		);
		this.name = 'WorkflowSessionPreparationError';
		this.summary = summary;
	}
}
