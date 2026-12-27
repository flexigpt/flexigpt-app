import type { ReactNode } from 'react';

import { ActionRow } from '@/managementsdk/app/components/managementui/action_row';

interface ManagementPluginCardProps {
	title: ReactNode;
	identity?: ReactNode;
	subtitle?: ReactNode;
	status?: ReactNode;
	disclosure?: ReactNode;
	description?: ReactNode;
	metadata?: ReactNode;
	actionLeading?: ReactNode;
	actions?: ReactNode;
	headerActions?: ReactNode;
	children?: ReactNode;
	className?: string;
}

/**
 * Header actions are retained for compatibility. New plugin cards should use
 * `status` and `disclosure` in the header, then `actionLeading` and `actions`
 * for mutations in the bottom row.
 *
 */
export function ManagementPluginCard({
	title,
	identity,
	subtitle,
	status,
	disclosure,
	description,
	metadata,
	actionLeading,
	actions,
	headerActions,
	children,
	className = '',
}: ManagementPluginCardProps) {
	const effectiveIdentity = identity ?? subtitle;

	return (
		<section className={`bg-base-100 border-base-content/10 rounded-2xl border p-4 shadow-sm ${className}`}>
			<div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
				<div className="min-w-0">
					<div className="text-base font-semibold wrap-break-word">{title}</div>

					{effectiveIdentity ? (
						<div className="text-base-content/60 mt-1 text-xs wrap-break-word">{effectiveIdentity}</div>
					) : null}
				</div>

				{status || disclosure || headerActions ? (
					<div className="flex max-w-full flex-wrap items-center justify-end gap-2">
						{status}
						{disclosure}
						{headerActions}
					</div>
				) : null}
			</div>

			{description ? (
				<div className="text-base-content/70 mt-3 text-sm wrap-break-word whitespace-pre-wrap">{description}</div>
			) : null}
			{metadata ? <div className="mt-3 flex flex-wrap gap-2">{metadata}</div> : null}
			{children}
			{actionLeading || actions ? <ActionRow leading={actionLeading}>{actions}</ActionRow> : null}
		</section>
	);
}
