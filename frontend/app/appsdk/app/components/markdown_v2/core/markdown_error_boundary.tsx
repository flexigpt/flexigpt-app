import type { ComponentType, ErrorInfo, ReactNode } from 'react';
import { Component } from 'react';

import type { MarkdownErrorFallbackProps } from '@/appsdk/app/components/markdown_v2/core/contracts';

interface MdErrProps {
	source: string;
	resetKey?: unknown;

	fallback?: ComponentType<MarkdownErrorFallbackProps> | null;

	children: ReactNode;
}

interface MdErrState {
	source: string;
	resetKey?: unknown;
	error: Error | null;
}

function DefaultFallback({ source }: MarkdownErrorFallbackProps) {
	return (
		<pre className="bg-base-200 text-error overflow-x-auto rounded-sm p-2">
			{`Failed to render message. Showing raw content below:

${source}`}
		</pre>
	);
}

export class MdErrorBoundary extends Component<MdErrProps, MdErrState> {
	public constructor(props: MdErrProps) {
		super(props);

		this.state = {
			source: props.source,
			resetKey: props.resetKey,
			error: null,
		};
	}

	public static getDerivedStateFromProps(props: MdErrProps, state: MdErrState): Partial<MdErrState> | null {
		if (state.source !== props.source || state.resetKey !== props.resetKey) {
			return {
				source: props.source,
				resetKey: props.resetKey,
				error: null,
			};
		}

		return null;
	}

	public static getDerivedStateFromError(error: unknown): Partial<MdErrState> {
		return {
			error: error instanceof Error ? error : new Error('Markdown rendering failed.'),
		};
	}

	public componentDidCatch(error: Error, info: ErrorInfo): void {
		console.error('Markdown render error', error, info);
	}

	public render() {
		if (!this.state.error) {
			return this.props.children;
		}

		const Fallback = this.props.fallback ?? DefaultFallback;

		return <Fallback source={this.props.source} error={this.state.error} />;
	}
}
