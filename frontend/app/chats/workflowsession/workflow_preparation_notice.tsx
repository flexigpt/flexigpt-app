import type { WorkflowPreparationSummary } from '@/spec/session/workflow_base';
import { WorkflowPreparationSeverity } from '@/spec/session/workflow_base';

import { workflowDestinationKey } from '@/chats/workflowsession/workflow_destination_overrides';

interface WorkflowPreparationNoticeProps {
	summary: WorkflowPreparationSummary;
}

function diagnosticSubjectLabel(
	summary: WorkflowPreparationSummary,
	diagnostic: NonNullable<WorkflowPreparationSummary['diagnostics']>[number]
): string | undefined {
	const subject = diagnostic.subject;
	if (!subject) {
		return undefined;
	}

	if (subject.bindingKey) {
		return (
			summary.entry.bindings.find(binding => binding.key === subject.bindingKey)?.displayName || 'Workflow binding'
		);
	}

	if (subject.destination) {
		return (
			summary.destinations.find(destination => {
				return (
					subject.destination &&
					workflowDestinationKey(destination.destination) === workflowDestinationKey(subject.destination)
				);
			})?.displayName || 'Workflow destination'
		);
	}

	if (subject.inputPath) {
		return 'Additional input';
	}

	if (subject.configurationField) {
		return 'Configuration';
	}

	return undefined;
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
			{summary.destinations.length > 0 ? (
				<div className="space-y-1 text-xs">
					<div className="font-medium">Prepared destinations</div>
					{summary.destinations.map(destination => (
						<div
							key={workflowDestinationKey(destination.destination)}
							className="bg-base-100/60 flex flex-wrap items-center gap-x-2 rounded-lg px-2 py-1"
						>
							<span>{destination.displayName || 'Workflow destination'}</span>
							<span className="text-base-content/70">{destination.targetDisplayName || 'Inherited target'}</span>
							{destination.modelDisplayName ? (
								<span className="text-base-content/70">Model: {destination.modelDisplayName}</span>
							) : null}
						</div>
					))}
				</div>
			) : null}
			{summary.diagnostics?.map((diagnostic, index) => (
				<div
					key={`${diagnostic.code}:${index}`}
					className={
						diagnostic.severity === WorkflowPreparationSeverity.Error
							? 'text-error text-xs'
							: 'text-base-content/70 text-xs'
					}
				>
					{diagnosticSubjectLabel(summary, diagnostic) ? (
						<span className="font-medium">{diagnosticSubjectLabel(summary, diagnostic)}: </span>
					) : null}
					<span>{diagnostic.message}</span>
				</div>
			))}
		</section>
	);
}
