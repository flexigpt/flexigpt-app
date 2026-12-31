interface ModelEdgePanelStatusTipProps {
	modelName: string;
	detail?: string;
	status?: string;
	showActivityIndicator?: boolean;
}

/**
 * Compact model and activity presentation for an EdgePanel toggle rail.
 */
export function ModelEdgePanelStatusTip({
	modelName,
	detail,
	status,
	showActivityIndicator,
}: ModelEdgePanelStatusTipProps) {
	const ariaLabel = [modelName, detail, status].filter(Boolean).join(', ');
	const showIndicator = showActivityIndicator ?? Boolean(status);

	return (
		<output
			className="flex max-w-full min-w-0 items-center gap-1.5 overflow-hidden text-xs whitespace-nowrap"
			aria-live={status ? 'polite' : 'off'}
			aria-label={ariaLabel}
		>
			<span className="min-w-0 truncate font-medium">{modelName}</span>
			{detail ? <span className="text-base-content/60 min-w-0 truncate">{detail}</span> : null}
			{status ? (
				<>
					<span className="text-base-content/70 shrink-0">{status}</span>
					{showIndicator ? <span className="loading loading-dots loading-sm shrink-0" aria-hidden="true" /> : null}
				</>
			) : null}
		</output>
	);
}
