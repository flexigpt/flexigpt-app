import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

import type { Extension } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { Compartment, EditorState, StateEffect, StateField, Transaction } from '@codemirror/state';
import {
	Decoration,
	drawSelection,
	EditorView,
	highlightActiveLine,
	highlightActiveLineGutter,
	keymap,
	lineNumbers,
} from '@codemirror/view';

import { monokaiEditorTheme } from '@/appsdk/app/components/codeeditor/monokai_theme';

interface SourceHighlight {
	from: number;
	to: number;
	error: boolean;
}

const setSourceHighlight = StateEffect.define<SourceHighlight | null>();

const sourceHighlightField = StateField.define<DecorationSet>({
	create: () => Decoration.none,

	update(previous, transaction) {
		let next = transaction.docChanged ? Decoration.none : previous;

		for (const effect of transaction.effects) {
			if (!effect.is(setSourceHighlight)) {
				continue;
			}

			if (!effect.value) {
				next = Decoration.none;
				continue;
			}

			const document = transaction.state.doc;
			const first = Math.max(1, Math.min(document.lines, effect.value.from));
			const last = Math.max(first, Math.min(document.lines, effect.value.to));

			const decoration = Decoration.line({
				class: effect.value.error ? 'cm-source-error' : 'cm-source-highlight',
			});

			const ranges = [];

			for (let line = first; line <= last; line += 1) {
				ranges.push(decoration.range(document.line(line).from));
			}

			next = Decoration.set(ranges);
		}

		return next;
	},

	provide: field => EditorView.decorations.from(field),
});

export interface SourceCodeEditorHandle {
	focus(): void;

	revealLines(from: number, to?: number, options?: { focus?: boolean; error?: boolean }): void;

	clearHighlight(): void;

	requestMeasure(): void;
}

interface SourceCodeEditorProps {
	value: string;
	onChange: (value: string) => void;
	onSave?: () => void;
	language?: Extension;
	readOnly?: boolean;
	ariaLabel?: string;
	className?: string;
}

export const SourceCodeEditor = forwardRef<SourceCodeEditorHandle, SourceCodeEditorProps>(function SourceCodeEditor(
	{ value, onChange, onSave, language, readOnly = false, ariaLabel = 'Source code', className = '' },
	ref
) {
	const host = useRef<HTMLDivElement>(null);
	const viewRef = useRef<EditorView | null>(null);

	const [languageSlot] = useState(() => new Compartment());
	const [readOnlySlot] = useState(() => new Compartment());

	const callbacks = useRef({ onChange, onSave });
	const initial = useRef({ value, language, readOnly, ariaLabel });
	const applyingExternalValue = useRef(false);

	useLayoutEffect(() => {
		callbacks.current = { onChange, onSave };
	}, [onChange, onSave]);

	useLayoutEffect(() => {
		if (!host.current) {
			return;
		}

		const options = initial.current;

		const state = EditorState.create({
			doc: options.value,
			extensions: [
				...monokaiEditorTheme,
				lineNumbers(),
				highlightActiveLine(),
				highlightActiveLineGutter(),
				drawSelection(),
				bracketMatching(),
				indentOnInput(),
				history(),
				sourceHighlightField,
				EditorState.tabSize.of(2),

				EditorView.contentAttributes.of({
					'aria-label': options.ariaLabel,
					spellcheck: 'false',
					'data-local-shortcuts': 'true',
				}),

				languageSlot.of(options.language ?? []),

				readOnlySlot.of([EditorState.readOnly.of(options.readOnly), EditorView.editable.of(!options.readOnly)]),

				EditorView.updateListener.of(update => {
					if (update.docChanged && !applyingExternalValue.current) {
						callbacks.current.onChange(update.state.doc.toString());
					}
				}),

				keymap.of([
					{
						key: 'Mod-s',
						run: () => {
							callbacks.current.onSave?.();
							return true;
						},
					},
					indentWithTab,
					...defaultKeymap,
					...historyKeymap,
				]),
			],
		});

		const view = new EditorView({
			state,
			parent: host.current,
		});

		viewRef.current = view;

		return () => {
			viewRef.current = null;
			view.destroy();
		};
	}, [languageSlot, readOnlySlot]);

	useLayoutEffect(() => {
		const view = viewRef.current;
		if (!view || view.state.doc.toString() === value) {
			return;
		}

		applyingExternalValue.current = true;

		try {
			view.dispatch({
				changes: {
					from: 0,
					to: view.state.doc.length,
					insert: value,
				},
				selection: { anchor: 0 },
				effects: setSourceHighlight.of(null),
				annotations: Transaction.addToHistory.of(false),
			});
		} finally {
			applyingExternalValue.current = false;
		}
	}, [value]);

	useLayoutEffect(() => {
		viewRef.current?.dispatch({
			effects: languageSlot.reconfigure(language ?? []),
		});
	}, [language, languageSlot]);

	useLayoutEffect(() => {
		viewRef.current?.dispatch({
			effects: readOnlySlot.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
		});
	}, [readOnly, readOnlySlot]);

	useImperativeHandle(
		ref,
		() => ({
			focus() {
				viewRef.current?.focus();
			},

			revealLines(from, to = from, options = {}) {
				const view = viewRef.current;

				if (!view || !Number.isFinite(from)) {
					return;
				}

				const document = view.state.doc;
				const first = Math.max(1, Math.min(document.lines, Math.trunc(from)));
				const last = Math.max(first, Math.min(document.lines, Number.isFinite(to) ? Math.trunc(to) : first));

				const start = document.line(first).from;

				view.dispatch({
					...(options.focus ? { selection: { anchor: start } } : {}),
					effects: [
						setSourceHighlight.of({
							from: first,
							to: last,
							error: options.error === true,
						}),
						EditorView.scrollIntoView(start, { y: 'center' }),
					],
				});

				if (options.focus) {
					view.focus();
				}
			},

			clearHighlight() {
				viewRef.current?.dispatch({
					effects: setSourceHighlight.of(null),
				});
			},

			requestMeasure() {
				viewRef.current?.requestMeasure();
			},
		}),
		[]
	);

	return (
		<div ref={host} className={`size-full min-h-0 min-w-0 overflow-hidden rounded-xl bg-[#272822] ${className}`} />
	);
});
