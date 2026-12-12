import type { ClipboardEvent as ReactClipboardEvent, RefObject } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { Value } from 'platejs';
import type { PlateEditor } from 'platejs/react';
import { usePlateEditor } from 'platejs/react';

import type { AttachedToolEntry } from '@/chats/composer/platedoc/tool_document_ops';
import {
	buildSingleParagraphValue,
	buildSingleParagraphValueChunked,
	clearAllMarks,
	createEmptyEditorValue,
	hasNonEmptyUserText,
	insertPlainTextAsSingleBlock,
	isCursorAtDocumentEnd,
	isSelectionOnlyEditorChange,
	isSimpleEmptyParagraphDocument,
	LARGE_TEXT_AUTOCHUNK_THRESHOLD_CHARS,
	LARGE_TEXT_AUTODECHUNK_THRESHOLD_CHARS,
	LARGE_TEXT_CHUNK_SIZE,
} from '@/chats/composer/platedoc/platedoc_utils';
import { createComposerEditorPlugins } from '@/chats/composer/platedoc/plugins';
import { getAttachedToolEntries } from '@/chats/composer/platedoc/tool_document_ops';

type ReplaceEditorDocumentFocusMode = 'none' | 'preserve' | 'end';

interface UseComposerDocumentArgs {
	isBusy: boolean;
	isActive: boolean;
}

interface UseComposerDocumentResult {
	editor: PlateEditor;
	contentRef: RefObject<HTMLDivElement | null>;
	hasText: boolean;
	hasTextRef: RefObject<boolean>;
	attachedToolEntries: AttachedToolEntry[];
	getAttachedToolEntriesSnapshot: (uniqueByIdentity?: boolean) => AttachedToolEntry[];
	onEditorChange: () => boolean;
	onEditorPaste: (event: ReactClipboardEvent<HTMLDivElement>) => void;
	scrollSelectionIntoEditorView: (_editor: unknown, domRange: Range) => void;
	replaceEditorDocument: (nextValue: Value, focus?: ReplaceEditorDocumentFocusMode) => void;
	resetEditorDocument: () => void;
	focusEditorAtEnd: () => void;
	focusEditorPreservingSelection: () => void;
}

function rangeBelongsToElement(domRange: Range, element: HTMLElement): boolean {
	return element.contains(domRange.commonAncestorContainer);
}

function getUsefulRangeRect(domRange: Range): DOMRect | undefined {
	const rects = [...domRange.getClientRects()].filter(rect => rect.width > 0 || rect.height > 0);
	if (rects.length > 0) {
		return rects.at(-1);
	}

	const rect = domRange.getBoundingClientRect();
	if (rect.width > 0 || rect.height > 0) {
		return rect;
	}

	return undefined;
}

export function useComposerDocument({ isBusy, isActive }: UseComposerDocumentArgs): UseComposerDocumentResult {
	const initialEditorValue = useMemo<Value>(() => createEmptyEditorValue(), []);
	const editorPlugins = useMemo(() => createComposerEditorPlugins(), []);
	const editor = usePlateEditor({
		plugins: editorPlugins,
		value: initialEditorValue,
	});

	const contentRef = useRef<HTMLDivElement | null>(null);
	const editorRef = useRef(editor);
	const isActiveRef = useRef(isActive);

	useLayoutEffect(() => {
		editorRef.current = editor;
	}, [editor]);
	useLayoutEffect(() => {
		isActiveRef.current = isActive;
	}, [isActive]);

	// doc version tick to re-run selection computations on any editor change
	const [docVersion, setDocVersion] = useState(0);

	// Cache "has text" so we don't re-scan the editor tree multiple times per render.
	const [hasText, setHasText] = useState(false);
	const hasTextRef = useRef(false);
	const isAutoChunkingRef = useRef(false);
	const lastPopulatedSelectionKeyRef = useRef(new Set());
	const idleChunkJobKindRef = useRef<'idle' | 'timeout' | null>(null);
	const docAnalysisTimerRef = useRef<number | null>(null);
	const scrollSelectionFrameRef = useRef<number | null>(null);
	const pendingScrollRangeRef = useRef<Range | null>(null);

	const syncDocumentDerivedState = useCallback((bumpDocVersion = true) => {
		const nextHasText = hasNonEmptyUserText(editorRef.current);
		hasTextRef.current = nextHasText;
		setHasText(prev => (prev === nextHasText ? prev : nextHasText));

		if (bumpDocVersion) {
			setDocVersion(v => v + 1);
		}
	}, []);

	// Debounce docVersion bumps so editor analysis runs in small batches.
	const scheduleDocRecompute = useCallback(() => {
		if (docAnalysisTimerRef.current !== null) {
			return;
		}
		docAnalysisTimerRef.current = window.setTimeout(() => {
			docAnalysisTimerRef.current = null;
			syncDocumentDerivedState(true);
		}, 5);
	}, [syncDocumentDerivedState]);

	useEffect(() => {
		return () => {
			if (docAnalysisTimerRef.current !== null) {
				window.clearTimeout(docAnalysisTimerRef.current);
				docAnalysisTimerRef.current = null;
			}
			if (scrollSelectionFrameRef.current !== null) {
				window.cancelAnimationFrame(scrollSelectionFrameRef.current);
				scrollSelectionFrameRef.current = null;
			}
		};
	}, []);

	// Auto-chunking job (runs outside the keystroke critical path).
	const idleChunkJobRef = useRef<number | null>(null);

	const cancelScheduledAutoChunk = useCallback(() => {
		const jobId = idleChunkJobRef.current;
		if (jobId === null) {
			return;
		}

		const w = window;
		if (idleChunkJobKindRef.current === 'idle' && typeof w.cancelIdleCallback === 'function') {
			w.cancelIdleCallback(jobId);
		} else {
			window.clearTimeout(jobId);
		}

		idleChunkJobRef.current = null;
		idleChunkJobKindRef.current = null;
	}, []);

	const runAfterNextPaint = useCallback((fn: () => void) => {
		window.requestAnimationFrame(() => {
			// Delayed focus work from a previously active tab must never steal
			// selection or scroll from the tab the user switched to.
			if (isActiveRef.current) {
				fn();
			}
		});
	}, []);

	const selectEditorEnd = useCallback(() => {
		const currentEditor = editorRef.current;
		if (!currentEditor) {
			return false;
		}

		const end = currentEditor.api.end([]);
		if (!end) {
			return false;
		}

		try {
			currentEditor.tf.withoutNormalizing(() => {
				currentEditor.tf.select(end);
				currentEditor.tf.collapse({ edge: 'end' });
			});
			return true;
		} catch {
			return false;
		}
	}, []);

	const focusEditableWithoutScrolling = useCallback((currentEditor: PlateEditor) => {
		const el = contentRef.current;
		if (el) {
			try {
				el.focus({ preventScroll: true });
				return true;
			} catch {
				// Fall through to Plate focus below.
			}
		}

		try {
			currentEditor.tf.focus();
			return true;
		} catch {
			return false;
		}
	}, []);

	const scrollDomRangeIntoEditorView = useCallback((domRange: Range | null | undefined) => {
		const container = contentRef.current;
		if (!container || !isActiveRef.current) {
			return;
		}

		if (domRange && !rangeBelongsToElement(domRange, container)) {
			return;
		}

		const rect = domRange ? getUsefulRangeRect(domRange) : null;

		if (!rect) {
			if (isCursorAtDocumentEnd(editorRef.current)) {
				container.scrollTop = container.scrollHeight;
			}
			return;
		}

		const containerRect = container.getBoundingClientRect();
		const padding = 12;

		if (rect.bottom > containerRect.bottom - padding) {
			container.scrollTop += rect.bottom - containerRect.bottom + padding;
			return;
		}

		if (rect.top < containerRect.top + padding) {
			container.scrollTop -= containerRect.top - rect.top + padding;
		}
	}, []);

	const scheduleScrollIntoEditorView = useCallback(
		(domRange: Range | null | undefined) => {
			if (!isActiveRef.current) {
				return;
			}

			pendingScrollRangeRef.current = domRange ? domRange.cloneRange() : null;

			if (scrollSelectionFrameRef.current !== null) {
				return;
			}

			scrollSelectionFrameRef.current = window.requestAnimationFrame(() => {
				scrollSelectionFrameRef.current = null;
				if (!isActiveRef.current) {
					pendingScrollRangeRef.current = null;
					return;
				}
				scrollDomRangeIntoEditorView(pendingScrollRangeRef.current);
				pendingScrollRangeRef.current = null;
			});
		},
		[scrollDomRangeIntoEditorView]
	);

	const scrollSelectionIntoEditorView = useCallback(
		(_editableEditor: unknown, domRange: Range) => {
			scheduleScrollIntoEditorView(domRange);
		},
		[scheduleScrollIntoEditorView]
	);

	const scrollEditorSelectionIntoView = useCallback(() => {
		const sel = window.getSelection();
		const container = contentRef.current;
		if (!isActiveRef.current || !container) {
			return;
		}

		if (sel && sel.rangeCount > 0) {
			try {
				const range = sel.getRangeAt(0).cloneRange();
				if (!rangeBelongsToElement(range, container)) {
					return;
				}
				range.collapse(false);

				scheduleScrollIntoEditorView(range);
				return;
			} catch {
				// noop
			}
		}

		scheduleScrollIntoEditorView(null);
	}, [scheduleScrollIntoEditorView]);

	const focusEditorPreservingSelection = useCallback(() => {
		const currentEditor = editorRef.current;
		if (!currentEditor || isBusy || !isActiveRef.current) {
			return;
		}

		runAfterNextPaint(() => {
			if (!focusEditableWithoutScrolling(currentEditor)) {
				return;
			}

			runAfterNextPaint(() => {
				scrollEditorSelectionIntoView();
			});
		});
	}, [focusEditableWithoutScrolling, isBusy, runAfterNextPaint, scrollEditorSelectionIntoView]);

	const focusEditorAtEnd = useCallback(() => {
		const currentEditor = editorRef.current;
		if (!currentEditor || isBusy || !isActiveRef.current) {
			return;
		}

		runAfterNextPaint(() => {
			if (!focusEditableWithoutScrolling(currentEditor)) {
				return;
			}

			selectEditorEnd();

			runAfterNextPaint(() => {
				selectEditorEnd();
				scrollEditorSelectionIntoView();
			});
		});
	}, [focusEditableWithoutScrolling, isBusy, runAfterNextPaint, scrollEditorSelectionIntoView, selectEditorEnd]);

	const autoChunkIfNeeded = useCallback(() => {
		if (isAutoChunkingRef.current) {
			return;
		}
		if (!isActiveRef.current) {
			// Never normalize a hidden editor while another tab owns selection.
			return;
		}
		if (!contentRef.current) {
			return;
		}

		const domLen = (contentRef.current.textContent ?? '').length;
		const ed = editorRef.current;
		const activeEl = document.activeElement;

		if (activeEl && !contentRef.current.contains(activeEl)) {
			return;
		}

		// Only operate on the simplest safe shape:
		// - single paragraph
		// - only text children
		const rootChildren = ed.children ?? [];
		if (rootChildren.length !== 1) {
			return;
		}
		const p = rootChildren[0];
		if (!p || p.type !== 'p' || !Array.isArray(p.children)) {
			return;
		}
		const pChildren = p.children;
		if (pChildren.some(c => typeof c?.text !== 'string')) {
			return;
		}

		// Avoid cursor jumps: only chunk/dechunk when user is typing at the end.
		if (!isCursorAtDocumentEnd(ed)) {
			return;
		}

		// Chunk: 1 huge leaf -> many leaves
		if (domLen >= LARGE_TEXT_AUTOCHUNK_THRESHOLD_CHARS && pChildren.length === 1) {
			const text = ed.api.string([]);
			if (text.length < LARGE_TEXT_AUTOCHUNK_THRESHOLD_CHARS) {
				return;
			}

			isAutoChunkingRef.current = true;
			try {
				ed.tf.withoutNormalizing(() => {
					ed.tf.setValue(buildSingleParagraphValueChunked(text, LARGE_TEXT_CHUNK_SIZE));
				});
				focusEditorAtEnd();
			} finally {
				isAutoChunkingRef.current = false;
			}
			return;
		}

		// Dechunk: many leaves -> 1 leaf (when user deletes a lot)
		if (domLen <= LARGE_TEXT_AUTODECHUNK_THRESHOLD_CHARS && pChildren.length > 1) {
			const text = ed.api.string([]);
			if (text.length > LARGE_TEXT_AUTODECHUNK_THRESHOLD_CHARS) {
				return;
			}

			isAutoChunkingRef.current = true;
			try {
				ed.tf.withoutNormalizing(() => {
					ed.tf.setValue(buildSingleParagraphValue(text));
				});
				focusEditorAtEnd();
			} finally {
				isAutoChunkingRef.current = false;
			}
		}
	}, [focusEditorAtEnd]);

	const scheduleAutoChunk = useCallback(() => {
		cancelScheduledAutoChunk();

		const w = window;
		if (typeof w.requestIdleCallback === 'function') {
			idleChunkJobKindRef.current = 'idle';
			idleChunkJobRef.current = w.requestIdleCallback(
				() => {
					idleChunkJobRef.current = null;
					idleChunkJobKindRef.current = null;
					autoChunkIfNeeded();
				},
				{ timeout: 250 }
			);
		} else {
			idleChunkJobKindRef.current = 'timeout';
			idleChunkJobRef.current = window.setTimeout(() => {
				idleChunkJobRef.current = null;
				idleChunkJobKindRef.current = null;
				autoChunkIfNeeded();
			}, 120);
		}
	}, [autoChunkIfNeeded, cancelScheduledAutoChunk]);

	useEffect(() => {
		return cancelScheduledAutoChunk;
	}, [cancelScheduledAutoChunk]);

	// The editor is mutable. docVersion invalidates the cached tool entries.
	// docVersion is unnecessary is the complaint here.
	// oxlint-disable-next-line react-hooks/exhaustive-deps
	const attachedToolEntries = useMemo(() => getAttachedToolEntries(editor), [editor, docVersion]);

	const getAttachedToolEntriesSnapshot = useCallback((uniqueByIdentity?: boolean) => {
		return getAttachedToolEntries(editorRef.current, uniqueByIdentity);
	}, []);

	const replaceEditorDocument = useCallback(
		(nextValue: Value, focus: ReplaceEditorDocumentFocusMode = 'none') => {
			const currentEditor = editorRef.current;
			if (!currentEditor) {
				return;
			}

			lastPopulatedSelectionKeyRef.current.clear();

			currentEditor.tf.withoutNormalizing(() => {
				try {
					currentEditor.tf.deselect();
				} catch {
					// noop
				}
				currentEditor.tf.setValue(nextValue);
			});

			syncDocumentDerivedState(true);

			if (focus === 'end') {
				focusEditorAtEnd();
			} else if (focus === 'preserve') {
				focusEditorPreservingSelection();
			}
		},
		[focusEditorAtEnd, focusEditorPreservingSelection, syncDocumentDerivedState]
	);

	const resetEditorDocument = useCallback(() => {
		replaceEditorDocument(createEmptyEditorValue(), 'end');
	}, [replaceEditorDocument]);

	const onEditorPaste = useCallback(
		(e: ReactClipboardEvent<HTMLDivElement>) => {
			e.preventDefault();
			e.stopPropagation();

			const text = e.clipboardData.getData('text/plain');
			if (!text) {
				return;
			}

			const currentEditor = editorRef.current;
			clearAllMarks(currentEditor);

			// PERF: if paste is huge AND the doc is truly the default empty paragraph,
			// set chunked value directly. Do not use "has text" as a proxy for
			// emptiness, or we can blow away template/tool nodes.
			if (isSimpleEmptyParagraphDocument(currentEditor) && text.length >= LARGE_TEXT_AUTOCHUNK_THRESHOLD_CHARS) {
				currentEditor.tf.withoutNormalizing(() => {
					currentEditor.tf.setValue(buildSingleParagraphValueChunked(text, LARGE_TEXT_CHUNK_SIZE));
				});

				syncDocumentDerivedState(true);
				selectEditorEnd();
				scrollEditorSelectionIntoView();
				cancelScheduledAutoChunk();
				return;
			}

			insertPlainTextAsSingleBlock(currentEditor, text);
			syncDocumentDerivedState(true);
			scheduleAutoChunk();
			scrollEditorSelectionIntoView();
		},
		[
			cancelScheduledAutoChunk,
			scheduleAutoChunk,
			scrollEditorSelectionIntoView,
			selectEditorEnd,
			syncDocumentDerivedState,
		]
	);

	const onEditorChange = useCallback(() => {
		const currentEditor = editorRef.current;
		if (isAutoChunkingRef.current || isSelectionOnlyEditorChange(currentEditor)) {
			// Avoid feedback loops and skip selection-only updates.
			return false;
		}

		scheduleDocRecompute();
		scheduleAutoChunk();
		return true;
	}, [scheduleAutoChunk, scheduleDocRecompute]);

	return {
		editor,
		contentRef,
		hasText,
		hasTextRef,
		attachedToolEntries,
		getAttachedToolEntriesSnapshot,
		onEditorChange,
		onEditorPaste,
		scrollSelectionIntoEditorView,
		replaceEditorDocument,
		resetEditorDocument,
		focusEditorAtEnd,
		focusEditorPreservingSelection,
	};
}
