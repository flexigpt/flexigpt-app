// appsdk/utils/diff/diff_utils_interface.ts

import type { TextRange } from '@/appsdk/utils/text/text_range';

/** Patch syntaxes recognized by a particular utility implementation. */
export enum DiffSyntax {
	Auto = 'auto',
	Unified = 'unified',
	Git = 'git',
	ApplyPatch = 'applyPatch',
}

/** Parsed file-change categories. */
export enum DiffChangeKind {
	Create = 'create',
	Modify = 'modify',
	Delete = 'delete',
	Rename = 'rename',
	Unknown = 'unknown',
}

/** Hunk line categories. */
export enum DiffLineKind {
	Context = 'context',
	Added = 'added',
	Removed = 'removed',
}

/** One parsed hunk line. */
export interface DiffLine {
	readonly kind: DiffLineKind;
	readonly text: string;
}

/** One parsed hunk with source and destination coordinates. */
export interface DiffHunk {
	readonly id: string;
	readonly oldStart: number;
	readonly oldCount: number;
	readonly newStart: number;
	readonly newCount: number;
	readonly lines: readonly DiffLine[];
}

/**
 * Parsed paths are untrusted identifiers.
 * They are not proof that a local target exists or is authorized for writing.
 */
export interface DiffFileChange {
	readonly id: string;
	readonly kind: DiffChangeKind;
	readonly oldPath?: string;
	readonly newPath?: string;
	readonly hunks: readonly DiffHunk[];
	readonly range: TextRange;
}

/** Parsing can retain partial information without claiming a valid complete patch. */
export enum DiffParseState {
	Complete = 'complete',
	Partial = 'partial',
	Invalid = 'invalid',
	Unsupported = 'unsupported',
}

/** Structured parse diagnostics. */
export interface DiffParseIssue {
	readonly code: string;
	readonly message: string;
	readonly range?: TextRange;
}

/** Pure parsing result suitable for inspection and selection UI. */
export interface DiffParseResult {
	readonly state: DiffParseState;
	readonly source: string;
	readonly files: readonly DiffFileChange[];
	readonly issues: readonly DiffParseIssue[];
}

/**
 * Read-only patch utility.
 *
 * It does not resolve native target paths, perform dry-run backend operations,
 * request permissions, or write files.
 */
export interface IDiffUtilities {
	readonly supportedSyntaxes: readonly DiffSyntax[];

	parse(request: { readonly source: string; readonly syntax: DiffSyntax }): DiffParseResult;
}
