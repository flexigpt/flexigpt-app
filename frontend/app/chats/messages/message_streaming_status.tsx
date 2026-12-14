export interface MessageStreamingContext {
	statusLabel?: string;
	workflowName?: string;
	modelName?: string;
	settings?: string[];
}

interface MessageStreamingStatusProps {
	streamText?: string;
	streamThinking?: string;
	context?: MessageStreamingContext;
}

export function MessageStreamingStatus({ streamText = '', streamThinking = '', context }: MessageStreamingStatusProps) {
	const label =
		context?.statusLabel ??
		(streamText.length > 0 ? 'Streaming' : streamThinking.length > 0 ? 'Thinking' : 'Waiting for response');
	const details = [
		context?.workflowName ? `Workflow: ${context.workflowName}` : undefined,
		context?.modelName ? `Model: ${context.modelName}` : undefined,
		...(context?.settings ?? []),
	].filter((value): value is string => Boolean(value));

	return (
		<output
			className="text-base-content inline-flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-xs"
			aria-live="polite"
		>
			<span>{label}</span>
			{details.map(detail => (
				<span
					key={detail}
					className="border-base-content/15 bg-base-200 text-base-content/70 rounded-full border px-1.5 py-0.5"
				>
					{detail}
				</span>
			))}
			<span className="loading loading-dots loading-sm" />
		</output>
	);
}
