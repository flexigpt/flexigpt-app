import { LuRefreshCw, LuTrash2 } from 'react-icons/lu';

import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { ArtifactSourceHealth } from '@/appsdk/artifacts/spec/artifact';
import { sourceHealthIsUnavailable, sourceHealthPresentation } from '@/appsdk/artifacts/lib/source_health';

interface SourceHealthStatusBadgeProps {
	health: ArtifactSourceHealth;
	prefix?: string;
}

export function SourceHealthStatusBadge({ health, prefix }: SourceHealthStatusBadgeProps) {
	const presentation = sourceHealthPresentation(health);

	if (presentation.tone === 'none') {
		return null;
	}

	return (
		<StatusBadge tone={presentation.tone === 'neutral' ? 'neutral' : 'warning'}>
			{prefix ? `${prefix}: ` : ''}
			{presentation.label}
		</StatusBadge>
	);
}

interface SourceHealthNoticeProps {
	health: ArtifactSourceHealth;
	sourceLabel: string;
	onRefresh?: () => void;
	onRelocate?: () => void;
	onRemove?: () => void;
	disabled?: boolean;
}

export function SourceHealthNotice({
	health,
	sourceLabel,
	onRefresh,
	onRelocate,
	onRemove,
	disabled = false,
}: SourceHealthNoticeProps) {
	const presentation = sourceHealthPresentation(health);

	if (presentation.tone === 'none') {
		return null;
	}

	const unavailable = sourceHealthIsUnavailable(health);
	const diagnostics = health.diagnostics ?? [];

	return (
		<div
			className={`flex gap-2 rounded-2xl border p-3 text-sm ${
				presentation.tone === 'neutral' ? 'border-base-content/15 bg-base-100' : 'border-warning/40 bg-warning/10'
			}`}
		>
			<div className="flex flex-1 items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<SourceHealthStatusBadge health={health} />
					<span className="font-medium">{sourceLabel}</span>
				</div>
				{presentation.actions.length > 0 ? (
					<div className="flex gap-2">
						{presentation.actions.includes('refresh') && onRefresh ? (
							<button type="button" className="btn btn-xs rounded-lg" disabled={disabled} onClick={onRefresh}>
								<LuRefreshCw size={13} />
								{unavailable ? 'Retry' : 'Refresh'}
							</button>
						) : null}

						{presentation.actions.includes('relocate') && onRelocate ? (
							<button type="button" className="btn btn-xs rounded-lg" disabled={disabled} onClick={onRelocate}>
								Relocate
							</button>
						) : null}

						{presentation.actions.includes('remove') && onRemove ? (
							<button
								type="button"
								className="btn btn-xs btn-ghost text-error rounded-lg"
								disabled={disabled}
								onClick={onRemove}
							>
								<LuTrash2 size={13} />
								Remove
							</button>
						) : null}
					</div>
				) : null}
			</div>

			{health.observedAt || health.observedRevision !== undefined ? (
				<div className="text-base-content/65 mt-2 text-xs">
					{health.observedAt ? `Last observed: ${health.observedAt}` : 'No successful observation is recorded.'}
					{health.observedRevision !== undefined ? ` · Source revision: ${health.observedRevision}` : ''}
				</div>
			) : null}

			{diagnostics.length > 0 ? (
				<ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
					{diagnostics.map((diagnostic, index) => (
						<li key={`${diagnostic.code}:${diagnostic.message}:${index}`}>
							{diagnostic.code ? `${diagnostic.code}: ` : ''}
							{diagnostic.message}
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
