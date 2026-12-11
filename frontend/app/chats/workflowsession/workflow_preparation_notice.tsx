import type { WorkflowPreparationSummary } from '@/spec/session/workflow_base';
import { WorkflowPreparationSeverity } from '@/spec/session/workflow_base';

interface WorkflowPreparationNoticeProps {
	summary: WorkflowPreparationSummary;
}

export function WorkflowPreparationNotice({ summary }: WorkflowPreparationNoticeProps) {
	return (
		<section
			className="border-warning/30 bg-warning/10 mb-2 space-y-2 rounded-2xl border p-3 text-sm"
			aria-label="Workflow preparation"
		>
			<h2 className="font-medium">Workflow preparation needs attention</h2>
			{summary.participants.map(participant => (
				<div key={participant.key} className="text-xs">
					<span className="font-medium">{participant.displayName || 'Participant'}</span>
					{participant.modelDisplayName ? <span>: {participant.modelDisplayName}</span> : null}
				</div>
			))}
			{summary.diagnostics?.map((diagnostic, index) => (
				<p
					key={`${diagnostic.code}:${index}`}
					className={
						diagnostic.severity === WorkflowPreparationSeverity.Error
							? 'text-error text-xs'
							: 'text-base-content/70 text-xs'
					}
				>
					{diagnostic.message}
				</p>
			))}
		</section>
	);
}
