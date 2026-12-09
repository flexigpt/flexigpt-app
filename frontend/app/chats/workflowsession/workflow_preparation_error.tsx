import type { WorkflowPreparationSummary } from '@/spec/workflow';
import { WorkflowPreparationSeverity } from '@/spec/workflow';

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
