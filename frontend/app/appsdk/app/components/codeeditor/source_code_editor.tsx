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
	charFrom?: number;
	charTo?: number;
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

			const charFrom =
				effect.value.charFrom === undefined ? undefined : Math.max(0, Math.min(document.length, effect.value.charFrom));
			const charTo =
				effect.value.charTo === undefined ? undefined : Math.max(0, Math.min(document.length, effect.value.charTo));
			const hasTokenSpan = charFrom !== undefined && charTo !== undefined && charTo > charFrom;

			const lineDecoration = Decoration.line({
				class: effect.value.error
					? 'cm-source-error'
					: hasTokenSpan
						? 'cm-source-highlight-bar'
						: 'cm-source-highlight',
			});

			const ranges = [];

			for (let line = first; line <= last; line += 1) {
				ranges.push(lineDecoration.range(document.line(line).from));
			}

			if (hasTokenSpan) {
				const mark = Decoration.mark({
					class: effect.value.error ? 'cm-source-token-error' : 'cm-source-token-highlight',
				});

				ranges.push(mark.range(charFrom, charTo));
			}

			next = Decoration.set(ranges, true);
		}

		return next;
	},

	provide: field => EditorView.decorations.from(field),
});

export interface SourceCodeEditorHandle {
	focus(): void;

	revealLines(
		from: number,
		to?: number,
		options?: { focus?: boolean; error?: boolean; charRange?: [number, number] }
	): void;

	revealRange(from: number, to: number, options?: { focus?: boolean; error?: boolean }): void;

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

			revealRange(from, to, options = {}) {
				const view = viewRef.current;

				if (!view || !Number.isFinite(from) || !Number.isFinite(to)) {
					return;
				}

				const document = view.state.doc;
				const charFrom = Math.max(0, Math.min(document.length, Math.trunc(from)));
				const charTo = Math.max(charFrom, Math.min(document.length, Math.trunc(to)));
				const first = document.lineAt(charFrom).number;
				const last = document.lineAt(Math.max(charFrom, charTo - 1)).number;

				view.dispatch({
					...(options.focus ? { selection: { anchor: charFrom } } : {}),
					effects: [
						setSourceHighlight.of({
							from: first,
							to: last,
							error: options.error === true,
							...(charTo > charFrom ? { charFrom, charTo } : {}),
						}),
						EditorView.scrollIntoView(charFrom, { x: 'center', y: 'center' }),
					],
				});

				if (options.focus) {
					view.focus();
				}
			},

			revealLines(from, to = from, options = {}) {
				const view = viewRef.current;

				if (!view || !Number.isFinite(from)) {
					return;
				}

				if (options.charRange) {
					const [charFrom, charTo] = options.charRange;

					if (Number.isFinite(charFrom) && Number.isFinite(charTo) && charTo > charFrom) {
						const document = view.state.doc;
						const clampedFrom = Math.max(0, Math.min(document.length, Math.trunc(charFrom)));
						const clampedTo = Math.max(clampedFrom, Math.min(document.length, Math.trunc(charTo)));
						const first = document.lineAt(clampedFrom).number;
						const last = document.lineAt(Math.max(clampedFrom, clampedTo - 1)).number;

						view.dispatch({
							...(options.focus ? { selection: { anchor: clampedFrom } } : {}),
							effects: [
								setSourceHighlight.of({
									from: first,
									to: last,
									error: options.error === true,
									charFrom: clampedFrom,
									charTo: clampedTo,
								}),
								EditorView.scrollIntoView(clampedFrom, { x: 'center', y: 'center' }),
							],
						});

						if (options.focus) {
							view.focus();
						}

						return;
					}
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
