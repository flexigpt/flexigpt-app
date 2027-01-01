import type { ReactNode } from 'react';
import { Component, useMemo } from 'react';

import { parsePatchFiles } from '@pierre/diffs';
import { FileDiff } from '@pierre/diffs/react';

import { useIsDarkTheme } from '@/appsdk/app/hooks/use_host_theme';
import { useNearViewport } from '@/appsdk/app/hooks/use_near_viewport';
import type { DiffFile, DiffHunk, DiffLocation, DiffSide } from '@/appsdk/app/components/diff/unified_diff';
import { serializeDiffHunk } from '@/appsdk/app/components/diff/unified_diff';

export interface DiffViewAnnotation {
	id: string;
	side: DiffSide;
	line: number;
	content: ReactNode;
}

interface DiffHunkViewProps {
	file: DiffFile;
	hunk: DiffHunk;
	style: 'split' | 'unified';
	annotations: DiffViewAnnotation[];
	onSelect: (selection: DiffLocation) => void;
	forceActive?: boolean;
}

interface BoundaryProps {
	children: ReactNode;
	fallback: ReactNode;
}

class RenderBoundary extends Component<BoundaryProps, { failed: boolean }> {
	public override state = { failed: false };

	public static getDerivedStateFromError() {
		return { failed: true };
	}

	public override render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}

function PlainHunk({ file, hunk, annotations, onSelect }: DiffHunkViewProps) {
	return (
		<div className="app-scrollbar-thin overflow-x-auto font-mono text-xs">
			{hunk.lines.map((line, index) => (
				<div key={index}>
					<div
						className={`flex min-w-max ${
							line.kind === 'addition' ? 'bg-success/10' : line.kind === 'deletion' ? 'bg-error/10' : ''
						}`}
					>
						{(['old', 'new'] as const).map(side => {
							const number = line[side];

							return (
								<button
									key={side}
									type="button"
									className="text-base-content/60 hover:bg-base-300 w-14 shrink-0 px-2 text-right"
									disabled={number === undefined}
									aria-label={number === undefined ? undefined : `Comment on ${side} line ${number}`}
									onClick={() => {
										if (number !== undefined) {
											onSelect({
												path: file.path,
												side,
												start: number,
												end: number,
											});
										}
									}}
								>
									{number}
								</button>
							);
						})}

						<pre className="px-3 py-0.5 whitespace-pre">
							{line.kind === 'addition' ? '+' : line.kind === 'deletion' ? '-' : ' '}
							{line.text}
						</pre>
					</div>

					{annotations
						.filter(annotation => line[annotation.side] === annotation.line)
						.map(annotation => (
							<div key={annotation.id} className="font-sans">
								{annotation.content}
							</div>
						))}
				</div>
			))}
		</div>
	);
}

function PierreHunk({ file, hunk, style, annotations, onSelect }: DiffHunkViewProps) {
	const dark = useIsDarkTheme();

	const metadata = useMemo(() => {
		const patch = serializeDiffHunk(file, hunk);
		const parsed = parsePatchFiles(patch);

		const result = parsed.flatMap(item => item.files)[0];

		if (!result) {
			throw new Error('This hunk could not be rendered.');
		}

		return result;
	}, [file, hunk]);

	const groupedAnnotations = useMemo(() => {
		const groups = new Map<string, DiffViewAnnotation[]>();

		for (const annotation of annotations) {
			const key = `${annotation.side}:${annotation.line}`;
			const existing = groups.get(key) ?? [];
			existing.push(annotation);
			groups.set(key, existing);
		}

		return [...groups.values()].map(group => ({
			side: group[0].side === 'new' ? ('additions' as const) : ('deletions' as const),
			lineNumber: group[0].line,
			metadata: group,
		}));
	}, [annotations]);

	return (
		<FileDiff
			fileDiff={metadata}
			options={{
				diffStyle: style,
				theme: 'github-light',
				...(dark ? { theme: 'github-dark' as const } : {}),
				disableFileHeader: true,
				enableLineSelection: true,
				onLineSelectionEnd: range => {
					if (!range) {
						return;
					}

					const side = range.side;

					if (!side || (range.endSide && range.endSide !== side)) {
						return;
					}

					onSelect({
						path: file.path,
						side: side === 'additions' ? 'new' : 'old',
						start: Math.min(range.start, range.end),
						end: Math.max(range.start, range.end),
					});
				},
			}}
			lineAnnotations={groupedAnnotations}
			renderAnnotation={annotation => (
				<div className="bg-base-200 text-base-content space-y-1 p-1 font-sans">
					{annotation.metadata.map(item => (
						<div key={item.id}>{item.content}</div>
					))}
				</div>
			)}
		/>
	);
}

export function DiffHunkView(props: DiffHunkViewProps) {
	const { elementRef, activated } = useNearViewport(true, '1000px 0px');

	const mount = activated || props.forceActive || props.annotations.length > 0;

	const estimatedLines =
		props.style === 'split' ? Math.max(props.hunk.newCount, props.hunk.oldCount) : props.hunk.lines.length;

	return (
		<div
			ref={elementRef}
			style={
				mount
					? undefined
					: {
							minHeight: Math.max(24, Math.min(24_000, estimatedLines * 20)),
						}
			}
		>
			{mount ? (
				<RenderBoundary key={`${props.file.id}:${props.hunk.id}:${props.style}`} fallback={<PlainHunk {...props} />}>
					<PierreHunk {...props} />
				</RenderBoundary>
			) : null}
		</div>
	);
}
