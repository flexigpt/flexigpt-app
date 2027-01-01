import { useEffect, useRef, useState } from 'react';
import { LuCode, LuSave, LuX } from 'react-icons/lu';

import { SourceCodeEditor } from '@/appsdk/app/components/codeeditor/source_code_editor';
import { diffLocationLabel } from '@/appsdk/app/components/diff/unified_diff';

import type { ReviewEdit, ReviewSeverity } from '@/codereviews/spec';

interface AnnotationEditorProps {
	initial: ReviewEdit;
	onSave: (edit: ReviewEdit) => void;
	onCancel: () => void;
	onAskAI?: () => void;
}

export function AnnotationEditor({ initial, onSave, onCancel, onAskAI }: AnnotationEditorProps) {
	const input = useRef<HTMLTextAreaElement>(null);
	const [body, setBody] = useState(initial.body);
	const [severity, setSeverity] = useState<ReviewSeverity | undefined>(initial.severity);

	const [suggesting, setSuggesting] = useState(initial.suggestion !== undefined);

	const [suggestion, setSuggestion] = useState(initial.suggestion ?? initial.anchor.lines.join('\n'));

	const [error, setError] = useState('');

	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			input.current?.focus({ preventScroll: true });
		});

		return () => {
			cancelAnimationFrame(frame);
		};
	}, []);

	const save = () => {
		if (!body.trim() && !suggesting) {
			setError('Write a comment or add a suggestion.');
			return;
		}

		if (suggesting && suggestion === initial.anchor.lines.join('\n') && !body.trim()) {
			setError('Change the suggested code before saving.');
			return;
		}

		try {
			onSave({
				anchor: initial.anchor,
				body,
				severity,
				category: initial.category,
				suggestion: suggesting ? suggestion : undefined,
			});
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'The comment could not be saved.');
		}
	};

	return (
		// oxlint-disable-next-line jsx-a11y/no-static-element-interactions
		<section
			className="bg-base-100 border-primary/40 space-y-2 rounded-xl border p-3 font-sans text-sm"
			data-disable-app-shortcuts="true"
			onKeyDown={event => {
				if (event.nativeEvent.isComposing) {
					return;
				}

				if (event.key === 'Escape') {
					event.preventDefault();
					event.stopPropagation();
					onCancel();
				}

				if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
					event.preventDefault();
					event.stopPropagation();

					if (!event.repeat) {
						save();
					}
				}
			}}
		>
			<div className="flex min-w-0 items-center justify-between gap-2">
				<span className="text-base-content/60 truncate font-mono text-xs">{diffLocationLabel(initial.anchor)}</span>

				<button
					type="button"
					className="btn btn-ghost btn-xs btn-circle"
					aria-label="Cancel comment"
					onClick={onCancel}
				>
					<LuX size={14} />
				</button>
			</div>

			<textarea
				ref={input}
				className="textarea min-h-20 w-full rounded-xl text-sm"
				value={body}
				placeholder="Write a comment..."
				aria-label="Review comment"
				onChange={event => {
					setBody(event.currentTarget.value);
					setError('');
				}}
			/>

			<div className="flex flex-wrap items-center gap-1">
				{(['blocker', 'issue', 'nit'] as const).map(value => (
					<button
						type="button"
						key={value}
						aria-pressed={severity === value}
						className={`btn btn-xs rounded-full capitalize ${severity === value ? 'btn-neutral' : 'btn-ghost'}`}
						onClick={() => {
							setSeverity(previous => (previous === value ? undefined : value));
						}}
					>
						{value}
					</button>
				))}

				{initial.anchor.side === 'new' ? (
					<button
						type="button"
						className={`btn btn-xs ml-auto rounded-lg ${suggesting ? 'btn-neutral' : 'btn-ghost'}`}
						aria-pressed={suggesting}
						onClick={() => {
							setSuggesting(value => !value);
						}}
					>
						<LuCode size={13} />
						Suggest code
					</button>
				) : null}
			</div>

			{suggesting ? (
				<>
					<div className="h-44 overflow-hidden rounded-xl">
						<SourceCodeEditor
							value={suggestion}
							onChange={setSuggestion}
							onSave={save}
							ariaLabel="Suggested replacement code"
						/>
					</div>

					<p className="text-base-content/60 text-xs">
						This replaces the selected lines. An empty replacement deletes them.
					</p>
				</>
			) : null}

			{error ? (
				<p role="alert" className="text-error text-xs">
					{error}
				</p>
			) : null}

			<div className="flex flex-wrap items-center justify-end gap-2">
				{onAskAI ? (
					<button type="button" className="btn btn-ghost btn-xs mr-auto rounded-lg" onClick={onAskAI}>
						Ask AI
					</button>
				) : null}

				<button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onCancel}>
					Cancel
				</button>

				<button type="button" className="btn btn-primary btn-sm rounded-xl" onClick={save}>
					<LuSave size={14} />
					Save
				</button>
			</div>
		</section>
	);
}
