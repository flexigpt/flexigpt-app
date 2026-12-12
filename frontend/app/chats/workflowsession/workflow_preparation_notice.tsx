import type { ResolutionItem } from '@/spec/session/base';
import type { WorkflowSessionPreparationFailure } from '@/spec/session/workflow';
import { SessionDiagnosticSeverity } from '@/spec/session/base';

interface WorkflowPreparationNoticeProps {
	failure: WorkflowSessionPreparationFailure;
}

function resolvedItemLabel(label: string, item: ResolutionItem | undefined): string | undefined {
	const displayName = item?.used?.displayName?.trim();

	if (!displayName) {
		return undefined;
	}

	return `${label}: ${displayName}`;
}

export function WorkflowPreparationNotice({ failure }: WorkflowPreparationNoticeProps) {
	const resolution = failure.resolution;
	const capturedSelections = [
		resolvedItemLabel('Model', resolution.model),
		resolvedItemLabel('Agent', resolution.agent),
		resolvedItemLabel('Workspace', resolution.workspace),
	].filter((value): value is string => value !== undefined);

	return (
		<section
			className="border-warning/30 bg-warning/10 mb-2 space-y-2 rounded-2xl border p-3 text-sm"
			aria-label="Workflow preparation"
		>
			<h2 className="font-medium">Workflow preparation needs attention</h2>
			<p className="text-xs">{failure.message}</p>
			{capturedSelections.length > 0 ? (
				<div className="text-base-content/70 flex flex-wrap gap-x-3 gap-y-1 text-xs">
					{capturedSelections.map(selection => (
						<span key={selection}>{selection}</span>
					))}
				</div>
			) : null}
			{resolution.diagnostics?.map((diagnostic, index) => (
				<div
					key={`${diagnostic.code}:${index}`}
					className={
						diagnostic.severity === SessionDiagnosticSeverity.Error
							? 'text-error text-xs'
							: 'text-base-content/70 text-xs'
					}
				>
					<span>{diagnostic.message}</span>
				</div>
			))}
		</section>
	);
}
