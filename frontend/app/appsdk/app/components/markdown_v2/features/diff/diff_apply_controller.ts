import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

import type {
	DiffApplyOutcome,
	DiffApplyPhase,
	InteractiveDiffFile,
	ParsedInteractiveDiff,
	Status,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import type {
	DiffPathCacheSnapshot,
	InteractiveDiffTargetSuggestion,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import type { ApplyUnifiedDiffDiagnostic } from '@/appsdk/host/spec/unified_diff';
import {
	buildInteractiveDiffRequest,
	createDiffApplyOutcome,
	interpretScopedApplyResult,
	isDiffApplyOutcomeComplete,
	MAX_INTERACTIVE_HUNK_PROBES,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import {
	EMPTY_DIFF_PATH_CACHE,
	inferInteractiveDiffTargets,
	normalizeDiffAbsolutePath,
	normalizeDiffTargetPaths,
	normalizeManualDiffTargetPath,
	sameDiffPathCacheSnapshot,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { markdownDiffDiagnostics } from '@/appsdk/app/components/markdown_v2/features/diff/markdown_diff_diagnostics';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { hostAppAPI } from '@/appsdk/app/spec/appapi';

const REVIEW_CONCURRENCY = 3;
const WRITE_CONCURRENCY = 3;
const CACHE_MAX_ENTRIES = 64;
const CACHE_MAX_SOURCE_BYTES = 16 * 1024 * 1024;

export type DiffApplyOperationKind = 'review' | 'apply' | 'review-hunks' | 'apply-hunks';

interface DiffApplyBusyState {
	id: number;
	kind: DiffApplyOperationKind;
	total: number;
	completed: number;
	activeFileIDs: string[];
	stopping: boolean;
}

export interface DiffApplyFileView {
	file: InteractiveDiffFile;
	pathInput: string;
	/**
	 * An absolute user target or an absolute target grounded by literal known
	 * file or directory evidence. Backend validation remains authoritative.
	 */
	targetPath: string;
	/**
	 * True only when the user selected or entered the target.
	 *
	 * A uniquely inferred candidate is useful evidence, but does not
	 * silently bypass a blocked backend review in aggregate Apply actions.
	 */
	hasExplicitTarget: boolean;
	/** Absolute target supplied to the backend for this scope. */
	effectiveTargetPath: string;
	candidates: string[];
	fingerprint: string;
	reviewOutcome?: DiffApplyOutcome;
	applyOutcome?: DiffApplyOutcome;
	hunkOutcomes: Record<string, DiffApplyOutcome>;
	hunkReviewAttempted: boolean;
	selectedHunkIDs: string[];
	status: Status;
	/** Eligible for aggregate Apply after backend review or hunk progress. */
	canApply: boolean;
	/** Eligible for explicit one-file Apply from patch details. */
	canApplyDirectly: boolean;
	canTryHunks: boolean;
	completedHunkCount: number;
	appliedHunkCount: number;
	alreadyAppliedHunkCount: number;
}

export interface DiffApplyController {
	files: DiffApplyFileView[];
	candidatesPopulated: boolean;
	setPathCache: (pathCache: DiffPathCacheSnapshot) => void;
	patchDiagnostics: ApplyUnifiedDiffDiagnostic[];
	strict: boolean;
	busy: DiffApplyBusyState | null;
	hasReviewResult: boolean;
	reviewedFileCount: number;
	readyFileCount: number;
	submittableFileCount: number;
	appliedFileCount: number;
	alreadyAppliedFileCount: number;
	blockedFileCount: number;
	needsInfoFileCount: number;
	pendingFileCount: number;
	partialFileCount: number;
	setStrict: (value: boolean) => void;
	setTargetPath: (fileID: string, value: string) => void;
	setHunkSelected: (fileID: string, hunkID: string, selected: boolean) => void;
	cancel: () => void;
	reviewAll: (force?: boolean) => Promise<void>;
	reviewFile: (fileID: string, force?: boolean) => Promise<void>;
	applyReady: () => Promise<void>;
	applyFile: (fileID: string) => Promise<void>;
	reviewHunks: (fileID: string, force?: boolean) => Promise<void>;
	applySelectedHunks: (fileID: string) => Promise<void>;
}

interface FileState {
	pathInput?: string;
	reviewOutcome?: DiffApplyOutcome;
	applyOutcome?: DiffApplyOutcome;
	hunkOutcomes: Record<string, DiffApplyOutcome>;
	hunkReviewAttempted: boolean;
	selectedHunkIDs: Set<string>;
	completedHunkIDs: Set<string>;
	appliedHunks: number;
	alreadyAppliedHunks: number;
}

interface Operation {
	id: number;
	cancelled: boolean;
}

function emptyFileState(pathInput?: string): FileState {
	return {
		pathInput,
		hunkOutcomes: {},
		hunkReviewAttempted: false,
		selectedHunkIDs: new Set(),
		completedHunkIDs: new Set(),
		appliedHunks: 0,
		alreadyAppliedHunks: 0,
	};
}

function absolutePath(value: string | undefined): string {
	return normalizeDiffAbsolutePath(value);
}

function pathIdentity(value: string): string {
	const normalized = absolutePath(value);
	return normalized.startsWith('//') || /^[A-Z]:\//.test(normalized) ? normalized.toLowerCase() : normalized;
}

function sameTargetCandidates(left: readonly string[] = [], right: readonly string[] = []): boolean {
	return left.length === right.length && left.every((path, index) => pathIdentity(path) === pathIdentity(right[index]));
}

function renameDestinationCandidates(file: InteractiveDiffFile, pathCache: DiffPathCacheSnapshot): string[] {
	return (
		inferInteractiveDiffTargets([{ id: file.id, kind: 'add', newPath: file.newPath }], pathCache).get(file.id)
			?.candidates ?? []
	);
}

async function concurrent<T>(
	items: readonly T[],
	limit: number,
	allowed: () => boolean,
	worker: (item: T) => Promise<void>
): Promise<void> {
	let cursor = 0;

	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (allowed()) {
				const index = cursor++;
				if (index >= items.length) {
					return;
				}
				await worker(items[index]);
			}
		})
	);
}

const pathWriteTails = new Map<string, Promise<void>>();
let writeBarrier: Promise<void> = Promise.resolve();
let activeWrites = 0;
const writeWaiters: Array<() => void> = [];

async function acquireWriteCapacity(): Promise<() => void> {
	if (activeWrites >= WRITE_CONCURRENCY) {
		await new Promise<void>(resolve => {
			writeWaiters.push(resolve);
		});
	} else {
		activeWrites += 1;
	}

	return () => {
		const next = writeWaiters.shift();
		if (next) {
			next();
		} else {
			activeWrites -= 1;
		}
	};
}

/**
 * Calls enter this queue in source order. Unknown targets and operations
 * that can affect more than one path form a barrier across all path queues.
 */
async function withWriteSlot<T>(view: DiffApplyFileView, work: () => Promise<T>): Promise<T> {
	const key = pathIdentity(view.effectiveTargetPath);
	const global = !key || view.file.kind === 'rename' || view.file.id === 'unsplit-section';

	const previous = global
		? Promise.all([writeBarrier, ...pathWriteTails.values()]).then(() => undefined)
		: Promise.all([writeBarrier, pathWriteTails.get(key)]).then(() => undefined);

	let releaseQueue!: () => void;
	const tail = new Promise<void>(resolve => {
		releaseQueue = resolve;
	});

	if (global) {
		writeBarrier = tail;
	} else {
		pathWriteTails.set(key, tail);
	}

	await previous;
	const releaseCapacity = await acquireWriteCapacity();

	try {
		return await work();
	} finally {
		releaseCapacity();
		releaseQueue();
		if (!global && pathWriteTails.get(key) === tail) {
			pathWriteTails.delete(key);
		}
	}
}

class DiffApplyRuntime {
	private readonly states = new Map<string, FileState>();
	private readonly listeners = new Set<() => void>();
	private readonly manualTargets = new Map<string, string>();
	private candidatesPopulated = false;
	private pathCache: DiffPathCacheSnapshot;
	private suggestions: Map<string, InteractiveDiffTargetSuggestion>;
	private strict = false;
	private sequence = 0;
	private operation: Operation | null = null;
	private busy: DiffApplyBusyState | null = null;
	private snapshot!: DiffApplyController;

	public constructor(
		private readonly parsed: ParsedInteractiveDiff,
		pathCache: DiffPathCacheSnapshot
	) {
		markdownDiffDiagnostics.count('runtimeCreations');
		this.pathCache = pathCache;
		this.suggestions = inferInteractiveDiffTargets(parsed.files, pathCache);
		this.candidatesPopulated =
			pathCache.populated === true || pathCache.filePaths.length > 0 || pathCache.directoryPaths.length > 0;
		this.publish();
	}

	public matchesSource(parsed: ParsedInteractiveDiff): boolean {
		return (
			this.parsed.isDiffLike === parsed.isDiffLike &&
			this.parsed.isOpenAIPatch === parsed.isOpenAIPatch &&
			this.parsed.files.length === parsed.files.length &&
			this.parsed.files.every((file, index) => {
				const candidate = parsed.files[index];
				return (
					file.id === candidate.id &&
					file.kind === candidate.kind &&
					file.oldPath === candidate.oldPath &&
					file.newPath === candidate.newPath &&
					file.requestText === candidate.requestText
				);
			})
		);
	}

	public getSnapshot = (): DiffApplyController => this.snapshot;

	public subscribe = (listener: () => void): (() => void) => {
		const previousSize = this.listeners.size;
		this.listeners.add(listener);
		markdownDiffDiagnostics.changeGauge('runtimeSubscriptions', this.listeners.size - previousSize);
		return () => {
			if (!this.listeners.delete(listener)) {
				return;
			}
			markdownDiffDiagnostics.changeGauge('runtimeSubscriptions', -1);
			if (this.listeners.size === 0) {
				this.cancel();
				pruneRuntimeCache();
			}
		};
	};

	public canEvict(): boolean {
		return this.listeners.size === 0 && this.operation === null;
	}

	public configure(pathCache: DiffPathCacheSnapshot): void {
		this.replacePathCache(pathCache);
	}

	public setPathCache = (pathCache: DiffPathCacheSnapshot): void => {
		this.replacePathCache(pathCache);
	};

	private replacePathCache(pathCache: DiffPathCacheSnapshot): void {
		markdownDiffDiagnostics.count('runtimeConfigurations');
		if (sameDiffPathCacheSnapshot(this.pathCache, pathCache)) {
			return;
		}
		const previous = this.suggestions;
		const previousCache = this.pathCache;
		const cleared =
			pathCache.populated !== true && pathCache.filePaths.length === 0 && pathCache.directoryPaths.length === 0;
		const scopeChanged = Boolean(previousCache.scopeKey && previousCache.scopeKey !== pathCache.scopeKey);
		const removedManualTargets = new Set<string>();
		for (const [fileID, path] of this.manualTargets) {
			if (
				cleared ||
				scopeChanged ||
				(pathCache.scopeKey !== undefined &&
					!pathCache.filePaths.some(candidate => pathIdentity(candidate) === pathIdentity(path)))
			) {
				this.manualTargets.delete(fileID);
				removedManualTargets.add(fileID);
			}
		}
		this.pathCache = pathCache;
		this.suggestions = inferInteractiveDiffTargets(this.parsed.files, pathCache);
		this.candidatesPopulated =
			pathCache.populated === true || pathCache.filePaths.length > 0 || pathCache.directoryPaths.length > 0;

		for (const file of this.parsed.files) {
			const state = this.states.get(file.id);
			const candidatesChanged = !sameTargetCandidates(
				previous.get(file.id)?.candidates,
				this.suggestions.get(file.id)?.candidates
			);
			const destinationChanged =
				file.kind === 'rename' &&
				!sameTargetCandidates(
					renameDestinationCandidates(file, previousCache),
					renameDestinationCandidates(file, pathCache)
				);
			if (
				state &&
				(cleared || scopeChanged || removedManualTargets.has(file.id) || candidatesChanged || destinationChanged)
			) {
				this.states.set(
					file.id,
					emptyFileState(cleared || scopeChanged || removedManualTargets.has(file.id) ? undefined : state.pathInput)
				);
			}
		}
		this.publish();
	}

	private state(fileID: string): FileState {
		let state = this.states.get(fileID);
		if (!state) {
			state = emptyFileState();
			this.states.set(fileID, state);
		}
		return state;
	}

	private view(fileID: string): DiffApplyFileView | undefined {
		return this.snapshot.files.find(view => view.file.id === fileID);
	}

	private publish(): void {
		markdownDiffDiagnostics.count('runtimePublications');
		const files: DiffApplyFileView[] = this.parsed.files.map(file => {
			const state = this.state(file.id);
			const suggestion = this.suggestions.get(file.id);
			const suggestedPath = suggestion?.groundedTargetPath ?? '';
			const pathInput = state.pathInput ?? suggestedPath;
			const absoluteInput = normalizeManualDiffTargetPath(pathInput);
			const manual = this.manualTargets.get(file.id);
			const candidates = normalizeDiffTargetPaths([...(suggestion?.candidates ?? []), ...(manual ? [manual] : [])]);
			const known = (path: string) =>
				Boolean(path) && candidates.some(candidate => pathIdentity(candidate) === pathIdentity(path));
			const targetPath = known(absoluteInput) ? absoluteInput : '';
			const hasExplicitTarget = state.pathInput !== undefined && Boolean(targetPath);
			const invalidTarget = pathInput.trim().length > 0 && !targetPath;
			const reportedTarget = absolutePath(
				state.applyOutcome?.resolvedTargetPath ?? state.reviewOutcome?.resolvedTargetPath
			);
			const hunkTargets = normalizeDiffTargetPaths(
				Object.values(state.hunkOutcomes).map(outcome => outcome.resolvedTargetPath)
			).filter(p => {
				return known(p);
			});
			const backendTarget = known(reportedTarget) ? reportedTarget : hunkTargets.length === 1 ? hunkTargets[0] : '';
			const effectiveTargetPath = targetPath || backendTarget;
			const outcome = state.applyOutcome ?? state.reviewOutcome;
			const partial =
				state.applyOutcome !== undefined &&
				isDiffApplyOutcomeComplete(state.applyOutcome.status) &&
				state.completedHunkIDs.size > 0 &&
				state.completedHunkIDs.size < file.hunks.length;

			// Partial is aggregate file progress, not a rewritten backend outcome.
			const status: Status = partial ? 'partial' : (outcome?.status ?? 'pending');
			const completed = isDiffApplyOutcomeComplete(status);
			const reviewed =
				state.reviewOutcome?.status === 'ready' ||
				Object.values(state.hunkOutcomes).some(out => out.status === 'ready');
			const completedHunkCount = completed
				? file.hunks.length
				: Math.min(file.hunks.length, state.completedHunkIDs.size);
			const hasApplyTarget = !completed && !invalidTarget && Boolean(effectiveTargetPath);

			return {
				file,
				pathInput,
				targetPath,
				hasExplicitTarget,
				effectiveTargetPath,
				candidates,
				fingerprint: `${file.id}\u0000${effectiveTargetPath}\u0000${this.strict}`,
				reviewOutcome: state.reviewOutcome,
				applyOutcome: state.applyOutcome,
				hunkOutcomes: state.hunkOutcomes,
				hunkReviewAttempted: state.hunkReviewAttempted,
				selectedHunkIDs: [...state.selectedHunkIDs],
				status,
				canApply: hasApplyTarget && (reviewed || completedHunkCount > 0),
				canApplyDirectly: hasApplyTarget && (hasExplicitTarget || reviewed || completedHunkCount > 0),
				canTryHunks: file.hunks.length > 0,
				completedHunkCount,
				appliedHunkCount: Math.min(file.hunks.length, state.appliedHunks),
				alreadyAppliedHunkCount: Math.min(file.hunks.length, state.alreadyAppliedHunks),
			};
		});

		const count = (status: Status) => files.filter(file => file.status === status).length;
		const reviewedFileCount = files.filter(
			file => file.reviewOutcome || Object.keys(file.hunkOutcomes).length > 0
		).length;

		this.snapshot = {
			files,
			candidatesPopulated: this.candidatesPopulated,
			setPathCache: this.setPathCache,
			patchDiagnostics: this.parsed.diagnostics,
			strict: this.strict,
			busy: this.busy,
			hasReviewResult: reviewedFileCount > 0,
			reviewedFileCount,
			readyFileCount: count('ready'),
			submittableFileCount: files.filter(file => file.canApply).length,
			appliedFileCount: count('applied'),
			alreadyAppliedFileCount: count('already-applied'),
			blockedFileCount: count('blocked'),
			needsInfoFileCount: count('needs-info'),
			pendingFileCount: count('pending'),
			partialFileCount: count('partial'),
			setStrict: this.setStrict,
			setTargetPath: this.setTargetPath,
			setHunkSelected: this.setHunkSelected,
			cancel: this.cancel,
			reviewAll: this.reviewAll,
			reviewFile: this.reviewFile,
			applyReady: this.applyReady,
			applyFile: this.applyFile,
			reviewHunks: this.reviewHunks,
			applySelectedHunks: this.applySelectedHunks,
		};

		for (const listener of this.listeners) {
			listener();
		}
	}

	private begin(kind: DiffApplyOperationKind, total: number): Operation | undefined {
		if (this.operation || total === 0) {
			return undefined;
		}
		const operation = { id: ++this.sequence, cancelled: false };
		this.operation = operation;
		this.busy = {
			id: operation.id,
			kind,
			total,
			completed: 0,
			activeFileIDs: [],
			stopping: false,
		};
		this.publish();
		return operation;
	}

	private finish(operation: Operation): void {
		if (this.operation !== operation) {
			return;
		}
		this.operation = null;
		this.busy = null;
		this.publish();
		pruneRuntimeCache();
	}

	private async request(
		operation: Operation,
		view: DiffApplyFileView,
		phase: DiffApplyPhase,
		hunkIDs?: string[]
	): Promise<DiffApplyOutcome | undefined> {
		if (operation.cancelled) {
			return undefined;
		}

		if (this.busy) {
			this.busy = {
				...this.busy,
				activeFileIDs: [...new Set([...this.busy.activeFileIDs, view.file.id])],
			};
			this.publish();
		}

		try {
			if (view.pathInput.trim() && !normalizeManualDiffTargetPath(view.pathInput)) {
				return createDiffApplyOutcome(
					phase,
					'needs-info',
					'Use an absolute literal target. Relative paths, roots, traversal, and patterns are not submitted.'
				);
			}
			if (phase === 'apply' && !absolutePath(view.effectiveTargetPath)) {
				return createDiffApplyOutcome(
					phase,
					'needs-info',
					'Review this change to resolve an absolute target, or select an absolute target.'
				);
			}

			if (view.file.id === 'unsplit-section') {
				return createDiffApplyOutcome(
					phase,
					'needs-info',
					'This patch needs separate file sections before a constrained file request can be submitted.'
				);
			}

			const targetPath = absolutePath(view.effectiveTargetPath);
			const renameCandidates =
				view.file.kind === 'rename' ? renameDestinationCandidates(view.file, this.pathCache) : [];
			const allowed = normalizeDiffTargetPaths([...(targetPath ? [targetPath] : view.candidates), ...renameCandidates]);

			if (allowed.length === 0) {
				return createDiffApplyOutcome(
					phase,
					'needs-info',
					this.pathCache.populated
						? 'No known absolute path matches this change. Select a candidate or enter an absolute target, then review again.'
						: 'No absolute target is available. Enter an absolute target, then review again.'
				);
			}

			/*
			 * The frontend only sends a path-constrained request. The backend
			 * remains authoritative for path validation, rename semantics,
			 * patch applicability, and every resulting status.
			 */
			markdownDiffDiagnostics.count(phase === 'dry-run' ? 'backendReviews' : 'backendApplies');
			const output = await hostAppAPI.applyUnifiedDiff({
				diffText: buildInteractiveDiffRequest(view.file, hunkIDs),
				dryRun: phase === 'dry-run',
				strict: this.strict,
				fileTargets: targetPath ? [{ oldPath: view.file.oldPath, newPath: view.file.newPath, targetPath }] : undefined,
				candidatePaths: allowed,
			});

			// Request constraints are frontend input. The backend's result and
			// final resolved path are authoritative presentation data.
			return interpretScopedApplyResult(output, phase);
		} catch (error) {
			return createDiffApplyOutcome(
				phase,
				'blocked',
				getErrorMessage(error, 'The diff request could not be completed.')
			);
		} finally {
			if (this.busy && this.operation === operation) {
				this.busy = {
					...this.busy,
					completed: Math.min(this.busy.total, this.busy.completed + 1),
					activeFileIDs: this.busy.activeFileIDs.filter(id => id !== view.file.id),
				};
				this.publish();
			}
		}
	}

	private recordCompleted(view: DiffApplyFileView, ids: string[], outcome: DiffApplyOutcome): void {
		if (!isDiffApplyOutcomeComplete(outcome.status)) {
			return;
		}

		const state = this.state(view.file.id);
		const fresh = ids.filter(id => !state.completedHunkIDs.has(id));
		for (const id of fresh) {
			state.completedHunkIDs.add(id);
			state.selectedHunkIDs.delete(id);
		}

		const reportedApplied = outcome.appliedHunkCount;
		const reportedAlreadyApplied = outcome.alreadyAppliedHunkCount;
		if (reportedApplied !== undefined || reportedAlreadyApplied !== undefined) {
			state.appliedHunks += Math.min(fresh.length, reportedApplied ?? 0);
			state.alreadyAppliedHunks += Math.min(
				Math.max(0, fresh.length - (reportedApplied ?? 0)),
				reportedAlreadyApplied ?? 0
			);
		} else if (outcome.status === 'already-applied') {
			state.alreadyAppliedHunks += fresh.length;
		} else {
			state.appliedHunks += fresh.length;
		}
	}

	private recordApply(view: DiffApplyFileView, ids: string[], outcome: DiffApplyOutcome, selectedOnly: boolean): void {
		const state = this.state(view.file.id);
		this.recordCompleted(view, ids, outcome);

		if (selectedOnly && isDiffApplyOutcomeComplete(outcome.status)) {
			const hunkOutcomes = { ...state.hunkOutcomes };
			for (const id of ids) {
				hunkOutcomes[id] = outcome;
			}
			state.hunkOutcomes = hunkOutcomes;
		}

		state.applyOutcome = outcome;
		this.publish();
	}

	private reviewFiles = async (fileID?: string, force = false): Promise<void> => {
		if (this.operation) {
			return;
		}
		const selected = this.snapshot.files.filter(view => {
			if (fileID && view.file.id !== fileID) {
				return false;
			}
			return force || (!view.reviewOutcome && !view.applyOutcome);
		});
		const operation = this.begin('review', selected.length);
		if (!operation) {
			return;
		}

		if (force) {
			for (const view of selected) {
				this.states.set(view.file.id, emptyFileState(this.state(view.file.id).pathInput));
			}
			this.publish();
		}

		try {
			await concurrent(
				selected,
				REVIEW_CONCURRENCY,
				() => !operation.cancelled,
				async previous => {
					const view = this.view(previous.file.id);
					if (!view) {
						return;
					}
					const outcome = await this.request(operation, view, 'dry-run');
					if (outcome && !operation.cancelled) {
						this.state(view.file.id).reviewOutcome = outcome;
						if (outcome.status === 'already-applied') {
							this.recordCompleted(
								view,
								view.file.hunks.map(hunk => hunk.id),
								outcome
							);
						}
						this.publish();
					}
				}
			);
		} finally {
			this.finish(operation);
		}
	};

	private applyFiles = async (fileID?: string): Promise<void> => {
		const selected = this.snapshot.files.filter(view => {
			if (fileID && view.file.id !== fileID) {
				return false;
			}

			// Aggregate Apply follows successful backend review. A one-file
			// Apply from patch details can intentionally use an explicit target.
			return fileID ? view.canApplyDirectly : view.canApply;
		});
		const operation = this.begin('apply', selected.length);
		if (!operation) {
			return;
		}

		try {
			// Enqueue in source order before awaiting any write.
			await Promise.all(
				selected.map(view =>
					withWriteSlot(view, async () => {
						if (operation.cancelled) {
							return;
						}
						const state = this.state(view.file.id);
						const remaining = view.file.hunks.filter(hunk => !state.completedHunkIDs.has(hunk.id)).map(hunk => hunk.id);
						const scoped = remaining.length < view.file.hunks.length ? remaining : undefined;
						const outcome = await this.request(operation, view, 'apply', scoped);
						if (outcome) {
							this.recordApply(view, remaining, outcome, false);
						}
					})
				)
			);
		} finally {
			this.finish(operation);
		}
	};

	public reviewHunks = async (fileID: string, force = false): Promise<void> => {
		if (this.operation) {
			return;
		}
		const view = this.view(fileID);
		if (!view || view.file.hunks.length > MAX_INTERACTIVE_HUNK_PROBES) {
			return;
		}
		const state = this.state(fileID);
		const hunks = view.file.hunks.filter(hunk => force || !state.hunkOutcomes[hunk.id]);
		const operation = this.begin('review-hunks', hunks.length);
		if (!operation) {
			return;
		}

		if (force) {
			this.states.set(fileID, {
				...emptyFileState(state.pathInput),
				hunkReviewAttempted: true,
			});
		} else {
			state.hunkReviewAttempted = true;
		}
		this.publish();

		try {
			await concurrent(
				hunks,
				2,
				() => !operation.cancelled,
				async hunk => {
					const current = this.view(fileID);
					if (!current) {
						return;
					}
					const outcome = await this.request(operation, current, 'dry-run', [hunk.id]);
					if (!outcome || operation.cancelled) {
						return;
					}
					const live = this.state(fileID);
					live.hunkOutcomes = { ...live.hunkOutcomes, [hunk.id]: outcome };
					if (outcome.status === 'ready') {
						live.selectedHunkIDs.add(hunk.id);
					} else if (outcome.status === 'already-applied') {
						this.recordCompleted(current, [hunk.id], outcome);
					}
					this.publish();
				}
			);
		} finally {
			this.finish(operation);
		}
	};

	public applySelectedHunks = async (fileID: string): Promise<void> => {
		const view = this.view(fileID);
		if (!view) {
			return;
		}
		const state = this.state(fileID);
		const ids = view.file.hunks
			.filter(
				hunk =>
					state.selectedHunkIDs.has(hunk.id) &&
					!state.completedHunkIDs.has(hunk.id) &&
					(Boolean(view.effectiveTargetPath) || state.hunkOutcomes[hunk.id]?.status === 'ready')
			)
			.map(hunk => hunk.id);
		const operation = this.begin('apply-hunks', ids.length > 0 ? 1 : 0);
		if (!operation) {
			return;
		}

		try {
			await withWriteSlot(view, async () => {
				if (operation.cancelled) {
					return;
				}
				const outcome = await this.request(operation, view, 'apply', ids);
				if (outcome) {
					this.recordApply(view, ids, outcome, true);
				}
			});
		} finally {
			this.finish(operation);
		}
	};

	public setStrict = (value: boolean): void => {
		if (this.operation || value === this.strict) {
			return;
		}
		this.strict = value;
		for (const [id, state] of this.states) {
			this.states.set(id, emptyFileState(state.pathInput));
		}
		this.publish();
	};

	public setTargetPath = (fileID: string, value: string): void => {
		if (this.operation || this.view(fileID)?.pathInput === value) {
			return;
		}
		const normalized = value.trim() ? normalizeManualDiffTargetPath(value) : '';
		if (value.trim() && !normalized) {
			this.manualTargets.delete(fileID);
			this.states.set(fileID, {
				...emptyFileState(value),
				reviewOutcome: createDiffApplyOutcome('dry-run', 'needs-info', 'Enter an absolute literal target path.'),
			});
			this.publish();
			return;
		}

		if (normalized) {
			this.manualTargets.set(fileID, normalized);
		} else {
			this.manualTargets.delete(fileID);
		}
		this.states.set(fileID, emptyFileState(normalized || undefined));
		this.publish();
	};

	public setHunkSelected = (fileID: string, hunkID: string, selected: boolean): void => {
		if (this.operation) {
			return;
		}
		const view = this.view(fileID);
		const state = this.state(fileID);
		if (
			!view?.file.hunks.some(hunk => hunk.id === hunkID) ||
			isDiffApplyOutcomeComplete(view.status) ||
			state.completedHunkIDs.has(hunkID) ||
			(!view.effectiveTargetPath && state.hunkOutcomes[hunkID]?.status !== 'ready')
		) {
			return;
		}
		if (selected) {
			state.selectedHunkIDs.add(hunkID);
		} else {
			state.selectedHunkIDs.delete(hunkID);
		}
		this.publish();
	};

	public cancel = (): void => {
		if (!this.operation || !this.busy || this.operation.cancelled) {
			return;
		}
		this.operation.cancelled = true;
		this.busy = { ...this.busy, stopping: true };
		this.publish();
	};

	public reviewAll = (force = false): Promise<void> => this.reviewFiles(undefined, force);
	public reviewFile = (fileID: string, force = false): Promise<void> => this.reviewFiles(fileID, force);
	public applyReady = (): Promise<void> => this.applyFiles();
	public applyFile = (fileID: string): Promise<void> => this.applyFiles(fileID);
}

interface CachedRuntime {
	runtime: DiffApplyRuntime;
	sourceBytes: number;
	ownerID?: string;
}

const runtimeCache = new Map<string, CachedRuntime>();

export function disposeDiffApplyControllerCaches(ownerID: string): void {
	for (const [key, entry] of runtimeCache) {
		if (entry.ownerID === ownerID) {
			entry.runtime.cancel();
			runtimeCache.delete(key);
		}
	}
	pruneRuntimeCache();
}

function estimateRuntimeSourceBytes(parsed: ParsedInteractiveDiff): number {
	let bytes = 0;
	for (const file of parsed.files) {
		bytes += file.requestText.length * 2;
		if (file.sourceText !== file.requestText) {
			bytes += file.sourceText.length * 2;
		}
		bytes += file.hunkPrefixText.length * 2;
		for (const hunk of file.hunks) {
			// Include string storage and a conservative per-hunk object cost.
			bytes += (hunk.sourceText.length + hunk.header.length) * 2 + 192;
		}
		for (const diagnostic of file.diagnostics) {
			bytes += (diagnostic.message.length + (diagnostic.code?.length ?? 0)) * 2;
		}
	}
	return bytes;
}

function pruneRuntimeCache(): void {
	let bytes = [...runtimeCache.values()].reduce((sum, entry) => sum + entry.sourceBytes, 0);
	for (const [key, entry] of runtimeCache) {
		if (runtimeCache.size <= CACHE_MAX_ENTRIES && bytes <= CACHE_MAX_SOURCE_BYTES) {
			break;
		}
		if (!entry.runtime.canEvict()) {
			continue;
		}
		runtimeCache.delete(key);
		bytes -= entry.sourceBytes;
	}
	markdownDiffDiagnostics.setGauge('runtimeCacheEntries', runtimeCache.size);
	markdownDiffDiagnostics.setGauge('runtimeCacheSourceBytes', bytes);
}

interface RuntimeSelection {
	parsed: ParsedInteractiveDiff;
	runtimeKey?: string;
	runtime: DiffApplyRuntime;
}

function selectRuntime(
	parsed: ParsedInteractiveDiff,
	pathCache: DiffPathCacheSnapshot,
	runtimeKey?: string
): RuntimeSelection {
	const existing = runtimeKey ? runtimeCache.get(runtimeKey) : undefined;

	return {
		parsed,
		runtimeKey,
		runtime: existing?.runtime.matchesSource(parsed) ? existing.runtime : new DiffApplyRuntime(parsed, pathCache),
	};
}

export function useDiffApplyController(
	parsed: ParsedInteractiveDiff,
	pathCache: DiffPathCacheSnapshot = EMPTY_DIFF_PATH_CACHE,
	scopeKey?: string,
	ownerID?: string
): DiffApplyController {
	const runtimeKey = scopeKey || undefined;
	const [selection, setSelection] = useState(() => selectRuntime(parsed, pathCache, runtimeKey));

	// Only source identity changes replace a runtime. Evidence is configured
	// separately in the commit phase and retains existing review state.
	if (selection.parsed !== parsed || selection.runtimeKey !== runtimeKey) {
		setSelection(selectRuntime(parsed, pathCache, runtimeKey));
	}

	const { runtime } = selection;

	useLayoutEffect(() => {
		runtime.configure(pathCache);
		if (runtimeKey) {
			// Only committed sessions enter the process-wide cache.
			runtimeCache.delete(runtimeKey);
			runtimeCache.set(runtimeKey, {
				runtime,
				ownerID,
				sourceBytes: runtimeKey.length * 2 + estimateRuntimeSourceBytes(parsed),
			});
			pruneRuntimeCache();
		}
	}, [ownerID, parsed, pathCache, runtime, runtimeKey]);

	return useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
}
