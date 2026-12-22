import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';

import { getErrorMessage } from '@/lib/error_utils';

import { backendAPI } from '@/apis/backendapi';

import type {
	DiffApplyOutcome,
	DiffApplyOutcomeStatus,
	DiffApplyPhase,
	InteractiveDiffFile,
	ParsedInteractiveDiff,
} from '@/components/markdown/diff/diff_apply_model';
import type { DiffPathCacheSnapshot } from '@/components/markdown/diff/diff_path_cache';
import type { DiffPathReviewSource } from '@/components/markdown/diff/diff_path_context';
import type { ApplyUnifiedDiffDiagnostic } from '@/components/markdown/diff/unified_diff';
import {
	buildInteractiveDiffRequest,
	createDiffApplyOutcome,
	interpretScopedApplyResult,
	isDiffApplyOutcomeComplete,
	MAX_INTERACTIVE_HUNK_PROBES,
} from '@/components/markdown/diff/diff_apply_model';
import {
	EMPTY_DIFF_PATH_CACHE,
	inferInteractiveDiffTargets,
	normalizeDiffTargetPaths,
	normalizeManualDiffTargetPath,
	sameDiffPathCacheSnapshot,
	withManualDiffTarget,
} from '@/components/markdown/diff/diff_path_cache';
import { useDiffPathReviewSource } from '@/components/markdown/diff/diff_path_context';

const REVIEW_CONCURRENCY = 3;
const WRITE_CONCURRENCY = 3;
const CACHE_MAX_ENTRIES = 64;
const CACHE_MAX_SOURCE_BYTES = 16 * 1024 * 1024;

type DiffApplyOperationKind = 'review' | 'apply' | 'review-hunks' | 'apply-hunks';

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
	 * An absolute user target or an absolute add-file target grounded by
	 * supplied directory evidence. Backend validation remains authoritative.
	 */
	targetPath: string;
	/** Absolute target supplied to the backend for this scope. */
	effectiveTargetPath: string;
	candidates: string[];
	fingerprint: string;
	reviewOutcome?: DiffApplyOutcome;
	applyOutcome?: DiffApplyOutcome;
	hunkOutcomes: Record<string, DiffApplyOutcome>;
	hunkReviewAttempted: boolean;
	selectedHunkIDs: string[];
	status: DiffApplyOutcomeStatus | 'pending';
	canApply: boolean;
	canTryHunks: boolean;
	completedHunkCount: number;
	appliedHunkCount: number;
	alreadyAppliedHunkCount: number;
}

export interface DiffApplyController {
	files: DiffApplyFileView[];
	candidatesPopulated: boolean;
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
	return normalizeDiffTargetPaths([value])[0] ?? '';
}

function pathIdentity(value: string): string {
	const normalized = absolutePath(value);
	return normalized.startsWith('//') || /^[A-Z]:\//.test(normalized) ? normalized.toLowerCase() : normalized;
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

	// oxlint-disable-next-line unicorn/consistent-function-scoping
	let releaseQueue: () => void = () => {};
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
	private pathSource: DiffPathReviewSource | undefined;
	private candidatesPopulated = false;
	private pathCache: DiffPathCacheSnapshot;
	private suggestions: ReturnType<typeof inferInteractiveDiffTargets>;
	private strict = false;
	private sequence = 0;
	private operation: Operation | null = null;
	private busy: DiffApplyBusyState | null = null;
	private snapshot!: DiffApplyController;

	public constructor(
		private readonly parsed: ParsedInteractiveDiff,
		pathCache: DiffPathCacheSnapshot
	) {
		this.pathCache = pathCache;
		this.suggestions = inferInteractiveDiffTargets(parsed.files, pathCache);
		this.candidatesPopulated = pathCache.populated === true || pathCache.filePaths.length > 0;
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
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
			if (this.listeners.size === 0) {
				this.pathSource = undefined;
				this.cancel();
				pruneRuntimeCache();
			}
		};
	};

	public canEvict(): boolean {
		return this.listeners.size === 0 && this.operation === null;
	}

	public configure(pathCache: DiffPathCacheSnapshot, pathSource?: DiffPathReviewSource): void {
		this.pathSource = pathSource;
		// Conversation-owned evidence changes only on review or manual commit.
		// A render-time empty snapshot must not replace a prepared scope.
		if (pathSource) {
			return;
		}
		this.replacePathCache(pathCache);
	}

	public releasePathSource(source?: DiffPathReviewSource): void {
		if (!source || this.pathSource === source) {
			this.pathSource = undefined;
		}
	}

	private replacePathCache(pathCache: DiffPathCacheSnapshot): void {
		if (sameDiffPathCacheSnapshot(this.pathCache, pathCache)) {
			return;
		}
		const previous = this.suggestions;
		this.pathCache = pathCache;
		this.suggestions = inferInteractiveDiffTargets(this.parsed.files, pathCache);
		for (const file of this.parsed.files) {
			const state = this.states.get(file.id);
			if (
				state &&
				state.pathInput === undefined &&
				previous.get(file.id)?.groundedTargetPath !== this.suggestions.get(file.id)?.groundedTargetPath
			) {
				this.states.set(file.id, emptyFileState());
			}
		}
		this.publish();
	}

	private prepareTargets(): string | undefined {
		try {
			if (this.pathSource) {
				const unresolved = this.parsed.files.filter(file => !this.states.get(file.id)?.pathInput);
				this.replacePathCache(this.pathSource.prepare(unresolved));
			}
			this.candidatesPopulated = true;
			this.publish();
			return undefined;
		} catch (error) {
			this.candidatesPopulated = false;
			this.publish();
			return getErrorMessage(error, 'Candidate paths could not be prepared for this message.');
		}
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
		const files: DiffApplyFileView[] = this.parsed.files.map(file => {
			const state = this.state(file.id);
			const suggestion = this.suggestions.get(file.id);
			const suggestedPath = suggestion?.groundedTargetPath ?? '';
			const pathInput = state.pathInput ?? suggestedPath;
			const absoluteInput = absolutePath(pathInput);
			const manual = this.manualTargets.get(file.id);
			const candidates = normalizeDiffTargetPaths([...(suggestion?.candidates ?? []), ...(manual ? [manual] : [])]);
			const known = (path: string) =>
				Boolean(path) && candidates.some(candidate => pathIdentity(candidate) === pathIdentity(path));
			const targetPath = known(absoluteInput) ? absoluteInput : '';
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
			const status = state.applyOutcome?.status ?? state.reviewOutcome?.status ?? 'pending';
			const completed = isDiffApplyOutcomeComplete(status);
			const reviewed =
				state.reviewOutcome?.status === 'ready' ||
				Object.values(state.hunkOutcomes).some(outcome => outcome.status === 'ready');
			const completedHunkCount = completed
				? file.hunks.length
				: Math.min(file.hunks.length, state.completedHunkIDs.size);

			return {
				file,
				pathInput,
				targetPath,
				effectiveTargetPath,
				candidates,
				fingerprint: `${file.id}\u0000${effectiveTargetPath}\u0000${this.strict}`,
				reviewOutcome: state.reviewOutcome,
				applyOutcome: state.applyOutcome,
				hunkOutcomes: state.hunkOutcomes,
				hunkReviewAttempted: state.hunkReviewAttempted,
				selectedHunkIDs: [...state.selectedHunkIDs],
				status,
				canApply:
					!completed &&
					!invalidTarget &&
					Boolean(effectiveTargetPath) &&
					(Boolean(targetPath) || reviewed || completedHunkCount > 0),
				canTryHunks: file.hunks.length > 0,
				completedHunkCount,
				appliedHunkCount: Math.min(file.hunks.length, state.appliedHunks),
				alreadyAppliedHunkCount: Math.min(file.hunks.length, state.alreadyAppliedHunks),
			};
		});

		const count = (status: DiffApplyFileView['status']) => files.filter(file => file.status === status).length;
		const reviewedFileCount = files.filter(
			file => file.reviewOutcome || Object.keys(file.hunkOutcomes).length > 0
		).length;

		this.snapshot = {
			files,
			candidatesPopulated: this.candidatesPopulated,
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
			if (view.pathInput.trim() && !absolutePath(view.pathInput)) {
				return createDiffApplyOutcome(phase, 'needs-info', 'The target override must be an absolute path.');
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
			const allowed = normalizeDiffTargetPaths(targetPath ? [targetPath] : view.candidates);
			if (allowed.length === 0) {
				return createDiffApplyOutcome(
					phase,
					'needs-info',
					'No known absolute target matches this change. Select or enter an absolute target.'
				);
			}
			if (view.file.kind === 'rename') {
				const destination = absolutePath(view.file.newPath);
				const grounded = inferInteractiveDiffTargets(
					[{ id: 'rename-destination', kind: 'add', newPath: view.file.newPath }],
					this.pathCache
				).get('rename-destination')?.groundedTargetPath;
				if (!destination || !grounded || pathIdentity(destination) !== pathIdentity(grounded)) {
					return createDiffApplyOutcome(
						phase,
						'needs-info',
						'A rename needs a known absolute destination in its patch header.'
					);
				}
			}
			const output = await backendAPI.applyUnifiedDiff({
				diffText: buildInteractiveDiffRequest(view.file, hunkIDs),
				dryRun: phase === 'dry-run',
				strict: this.strict,
				fileTargets: targetPath ? [{ oldPath: view.file.oldPath, newPath: view.file.newPath, targetPath }] : undefined,
				candidatePaths: allowed,
			});

			const outcome = interpretScopedApplyResult(output, phase);
			const resolved = absolutePath(outcome.resolvedTargetPath || targetPath);
			if (
				(output.files?.length ?? output.summary.files) !== 1 ||
				(resolved && !allowed.some(path => pathIdentity(path) === pathIdentity(resolved)))
			) {
				return createDiffApplyOutcome(
					phase,
					'blocked',
					'The backend returned a target outside this constrained file request.',
					outcome.diagnostics
				);
			}
			if (!resolved && (outcome.status === 'ready' || isDiffApplyOutcomeComplete(outcome.status))) {
				return createDiffApplyOutcome(
					phase,
					'needs-info',
					'The backend did not identify an allowed absolute target. Select a target and review again.',
					outcome.diagnostics
				);
			}
			return { ...outcome, resolvedTargetPath: resolved || undefined };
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

		const total = view.file.hunks.length;
		const completed = Math.min(total, state.completedHunkIDs.size);
		state.applyOutcome =
			completed > 0 && completed < total
				? {
						...outcome,
						status: 'partial',
						message: `${completed} of ${total} hunks are complete. ${outcome.message}`,
					}
				: completed === total && total > 0 && isDiffApplyOutcomeComplete(outcome.status)
					? {
							...outcome,
							status: state.appliedHunks > 0 ? 'applied' : 'already-applied',
							message: `${completed} of ${total} hunks are complete.`,
						}
					: outcome;
		this.publish();
	}

	private reviewFiles = async (fileID?: string, force = false): Promise<void> => {
		if (this.operation) {
			return;
		}
		const preparationError = this.prepareTargets();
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
					const outcome = preparationError
						? createDiffApplyOutcome('dry-run', 'needs-info', preparationError)
						: await this.request(operation, view, 'dry-run');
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
		const selected = this.snapshot.files.filter(view => (!fileID || view.file.id === fileID) && view.canApply);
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
		const previous = this.view(fileID);
		if (!previous || previous.file.hunks.length > MAX_INTERACTIVE_HUNK_PROBES) {
			return;
		}
		const preparationError = this.prepareTargets();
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
					const outcome = preparationError
						? createDiffApplyOutcome('dry-run', 'needs-info', preparationError)
						: await this.request(operation, current, 'dry-run', [hunk.id]);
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
			this.states.set(fileID, {
				...emptyFileState(value),
				reviewOutcome: createDiffApplyOutcome('dry-run', 'needs-info', 'Enter an absolute literal target path.'),
			});
			this.publish();
			return;
		}
		if (normalized) {
			try {
				this.pathSource?.registerManualPath(normalized);
			} catch (error) {
				this.states.set(fileID, {
					...emptyFileState(value),
					reviewOutcome: createDiffApplyOutcome('dry-run', 'needs-info', getErrorMessage(error, 'Target not saved.')),
				});
				this.publish();
				return;
			}
			this.manualTargets.set(fileID, normalized);
		} else {
			this.manualTargets.delete(fileID);
		}
		this.states.set(fileID, emptyFileState(normalized));
		if (normalized) {
			this.replacePathCache(withManualDiffTarget(this.pathCache, normalized));
		}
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
			entry.runtime.releasePathSource();
			runtimeCache.delete(key);
		}
	}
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
}

export function useDiffApplyController(
	parsed: ParsedInteractiveDiff,
	pathCache: DiffPathCacheSnapshot = EMPTY_DIFF_PATH_CACHE,
	scopeKey?: string
): DiffApplyController {
	const pathSource = useDiffPathReviewSource();
	const namespace = pathSource?.scopeKey ?? pathCache.scopeKey ?? '';
	const runtimeKey = scopeKey ? JSON.stringify([namespace, scopeKey]) : undefined;
	const runtime = useMemo(() => {
		if (!runtimeKey) {
			return new DiffApplyRuntime(parsed, pathCache);
		}
		const existing = runtimeCache.get(runtimeKey);
		if (existing?.runtime.matchesSource(parsed)) {
			runtimeCache.delete(runtimeKey);
			runtimeCache.set(runtimeKey, existing);
			return existing.runtime;
		}
		const created = new DiffApplyRuntime(parsed, pathCache);
		runtimeCache.set(runtimeKey, {
			runtime: created,
			ownerID: pathSource?.ownerID,
			sourceBytes: runtimeKey.length * 2 + estimateRuntimeSourceBytes(parsed),
		});
		pruneRuntimeCache();
		return created;
		// Cache changes configure the existing runtime without clearing results.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [parsed, runtimeKey]);

	useLayoutEffect(() => {
		runtime.configure(pathCache, pathSource);
		return () => {
			runtime.releasePathSource(pathSource);
		};
	}, [pathCache, pathSource, runtime]);

	return useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
}
