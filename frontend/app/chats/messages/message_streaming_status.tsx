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
		(streamText.length > 0 ? 'Writing response' : streamThinking.length > 0 ? 'Thinking' : 'Waiting for response');
	const description = [
		context?.workflowName ? `Workflow: ${context.workflowName}` : undefined,
		context?.modelName ? `Model: ${context.modelName}` : undefined,
		...(context?.settings ?? []),
	]
		.filter((value): value is string => Boolean(value))
		.join('\n');

	return (
		<output
			className="text-base-content inline-flex min-h-6 items-center gap-2 text-xs"
			aria-live="polite"
			title={description || undefined}
		>
			<span>{label}</span>
			<span className="loading loading-dots loading-sm" aria-hidden="true" />
		</output>
	);
}
