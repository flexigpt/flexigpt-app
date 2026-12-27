import type { ResolutionItem } from '@/appsdk/spec/sessions/base';
import type { WorkflowSessionPreparationFailure } from '@/appsdk/spec/sessions/workflow';
import { SessionDiagnosticSeverity } from '@/appsdk/spec/sessions/base';

interface WorkflowPreparationNoticeProps {
	failure: WorkflowSessionPreparationFailure;
}

function resolvedItemLabel(label: string, item: ResolutionItem | undefined): string | undefined {
	const name = item?.used?.displayName?.trim();
	return name ? `${label}: ${name}` : undefined;
}

export function WorkflowPreparationNotice({ failure }: WorkflowPreparationNoticeProps) {
	const resolution = failure.resolution;
	const selections = [
		resolvedItemLabel('Model', resolution.model),
		resolvedItemLabel('Agent', resolution.agent),
		resolvedItemLabel('Workspace', resolution.workspace),
	].filter((value): value is string => value !== undefined);
	const diagnostics = resolution.diagnostics ?? [];

	return (
		<section
			className="border-warning/30 bg-warning/10 mb-2 space-y-2 rounded-xl border p-3 text-sm"
			aria-label="Request needs attention"
		>
			{/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role*/}
			<p role="status">Check the message settings before sending.</p>
			{failure.message || selections.length > 0 || diagnostics.length > 0 ? (
				<details className="text-xs">
					<summary className="cursor-pointer">Details</summary>
					<div className="mt-2 space-y-2">
						<p>{failure.message}</p>
						{selections.map(selection => (
							<p key={selection} className="text-base-content/70">
								{selection}
							</p>
						))}
						{diagnostics.map((diagnostic, index) => (
							<p
								key={`${diagnostic.code}:${index}`}
								className={
									diagnostic.severity === SessionDiagnosticSeverity.Error ? 'text-error' : 'text-base-content/70'
								}
							>
								{diagnostic.message}
							</p>
						))}
					</div>
				</details>
			) : null}
		</section>
	);
}
