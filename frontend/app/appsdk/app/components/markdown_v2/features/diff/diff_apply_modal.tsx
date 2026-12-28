import type { ReactNode } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FiChevronRight } from 'react-icons/fi';

import type { DropdownItem } from '@/appsdk/app/components/dropdown';
import type {
	DiffApplyController,
	DiffApplyFileView,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_controller';
import type {
	DiffApplyOutcome,
	DiffApplyOutcomeStatus,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import { Dropdown } from '@/appsdk/app/components/dropdown';
import {
	getDiffControllerOutcomeSummary,
	getDiffOutcomeSummaryLabel,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_action_presentation';
import {
	diffStatusTint,
	isDiffApplyOutcomeComplete,
	MAX_INTERACTIVE_HUNK_PROBES,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import {
	renderDiagnosticsPanel,
	uniqueDiagnostics,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_diagnostic';
import {
	getDiffPathForFile,
	normalizeManualDiffTargetPath,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { DiffStatusList } from '@/appsdk/app/components/markdown_v2/features/diff/diff_status_list';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';

interface DiffApplyModalProps {
	isOpen: boolean;
	onClose: () => void;
	controller: DiffApplyController;
	focusFileID?: string;
}

function LazyPanel({
	summary,
	children,
	defaultOpen = false,
}: {
	summary: ReactNode;
	children: () => ReactNode;
	defaultOpen?: boolean;
}) {
	const [open, setOpen] = useState(defaultOpen);
	const id = useId();

	return (
		<div className="border-base-content/15 rounded-lg border">
			<button
				type="button"
				className="flex w-full items-center justify-between gap-2 p-2 text-left text-xs"
				aria-expanded={open}
				aria-controls={id}
				onClick={() => {
					setOpen(current => !current);
				}}
			>
				{summary}
				<FiChevronRight size={12} className={open ? 'rotate-90' : ''} />
			</button>
			{open ? (
				<div id={id} className="border-t p-2">
					{children()}
				</div>
			) : null}
		</div>
	);
}

function OutcomeNotice({ label, outcome }: { label: string; outcome?: DiffApplyOutcome }) {
	if (!outcome) {
		return null;
	}
	const tone =
		outcome.status === 'blocked'
			? 'text-error'
			: outcome.status === 'needs-info' || outcome.status === 'partial'
				? 'text-warning'
				: 'text-base-content/70';

	return (
		<p className={`${tone} text-xs whitespace-pre-wrap`}>
			<span className="font-medium">{label}: </span>
			{outcome.message}
		</p>
	);
}

function HunkPanel({ view, controller }: { view: DiffApplyFileView; controller: DiffApplyController }) {
	const inputPrefix = useId();
	const autoReviewRequestedRef = useRef(false);
	const hunkIndexes = useMemo(() => new Map(view.file.hunks.map((hunk, index) => [hunk.id, index])), [view.file.hunks]);
	const fileComplete = isDiffApplyOutcomeComplete(view.status);
	const statusFor = (id: string): DiffApplyOutcomeStatus | 'pending' =>
		view.hunkOutcomes[id]?.status ?? (fileComplete ? view.status : 'pending');
	const selectable = (id: string) =>
		!fileComplete &&
		!isDiffApplyOutcomeComplete(statusFor(id)) &&
		(Boolean(view.effectiveTargetPath) || statusFor(id) === 'ready');
	const selectedCount = view.selectedHunkIDs.filter(id => selectable(id)).length;
	const reviewed = Object.keys(view.hunkOutcomes).length > 0;
	const busy = controller.busy !== null;

	useEffect(() => {
		if (
			autoReviewRequestedRef.current ||
			view.hunkReviewAttempted ||
			reviewed ||
			fileComplete ||
			busy ||
			view.file.hunks.length > MAX_INTERACTIVE_HUNK_PROBES
		) {
			return;
		}

		let cancelled = false;
		queueMicrotask(() => {
			if (!cancelled) {
				autoReviewRequestedRef.current = true;
				void controller.reviewHunks(view.file.id);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [busy, controller, fileComplete, reviewed, view.file.hunks.length, view.file.id, view.hunkReviewAttempted]);

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<button
					type="button"
					className="btn btn-xs rounded-lg"
					disabled={busy || view.file.hunks.length > MAX_INTERACTIVE_HUNK_PROBES}
					onClick={() => {
						void controller.reviewHunks(view.file.id, reviewed || fileComplete);
					}}
				>
					{reviewed || fileComplete ? 'Re-review hunks' : 'Review hunks'}
				</button>
				<button
					type="button"
					className="btn btn-primary btn-xs rounded-lg"
					disabled={busy || selectedCount === 0}
					onClick={() => {
						void controller.applySelectedHunks(view.file.id);
					}}
				>
					Apply selected ({selectedCount})
				</button>
			</div>

			<output className="text-base-content/70 block text-xs">
				{view.completedHunkCount} complete out of {view.file.hunks.length}
				{' · '}
				{view.alreadyAppliedHunkCount} already applied
			</output>

			{view.file.hunks.length > MAX_INTERACTIVE_HUNK_PROBES ? (
				<p className="text-warning text-xs">
					Individual review is limited to {MAX_INTERACTIVE_HUNK_PROBES} hunks. File review remains available.
				</p>
			) : null}

			<DiffStatusList
				items={view.file.hunks}
				itemKey={hunk => hunk.id}
				status={hunk => statusFor(hunk.id)}
				label="Hunk status"
				className="max-h-96"
				renderItem={hunk => {
					const index = hunkIndexes.get(hunk.id) ?? 0;
					const checkboxID = `${inputPrefix}-${index}`;
					const outcome = view.hunkOutcomes[hunk.id];
					const status = statusFor(hunk.id);
					const justApplied = outcome?.phase === 'apply' && outcome.status === 'applied';

					return (
						<section
							className={`space-y-2 rounded-xl border p-3 ${
								status === 'pending' ? 'border-warning/30 bg-warning/10' : diffStatusTint(status)
							}`}
						>
							<label htmlFor={checkboxID} className="flex items-start gap-2 text-xs">
								<input
									id={checkboxID}
									aria-label={`Hunk ${index + 1}`}
									type="checkbox"
									className="checkbox checkbox-xs mt-0.5"
									checked={selectable(hunk.id) && view.selectedHunkIDs.includes(hunk.id)}
									disabled={busy || !selectable(hunk.id)}
									onChange={event => {
										controller.setHunkSelected(view.file.id, hunk.id, event.currentTarget.checked);
									}}
								/>
								<span className="min-w-0">
									<span className="font-medium">Hunk {index + 1}</span>
									<span className={`ml-2 ${status === 'pending' ? 'text-warning' : ''}`} title={outcome?.recordedAt}>
										{justApplied
											? 'Applied in this review'
											: status === 'pending'
												? 'Review pending'
												: status.replaceAll('-', ' ')}
									</span>
									<code className="mt-1 block break-all">{hunk.header}</code>
								</span>
							</label>
							<LazyPanel summary="Hunk source">
								{() => (
									<pre className="app-bg-code app-text-code max-h-64 overflow-auto p-2 text-xs whitespace-pre">
										<code>{hunk.sourceText}</code>
									</pre>
								)}
							</LazyPanel>
							<OutcomeNotice label="Result" outcome={outcome} />
						</section>
					);
				}}
			/>
		</div>
	);
}

function TargetPathPanel({ view, controller }: { view: DiffApplyFileView; controller: DiffApplyController }) {
	const inputID = useId();
	const [draft, setDraft] = useState(view.pathInput);
	const busy = controller.busy !== null;
	const candidates = view.candidates;
	const dropdownItems = useMemo(
		() =>
			Object.fromEntries(candidates.map(candidate => [candidate, { isEnabled: true }])) as Record<string, DropdownItem>,
		[candidates]
	);
	const valid = !draft.trim() || Boolean(normalizeManualDiffTargetPath(draft));

	const commit = () => {
		if (!busy && valid && draft !== view.pathInput) {
			controller.setTargetPath(view.file.id, draft);
		}
	};

	return (
		<div className="space-y-2">
			<p className="text-base-content/60 text-xs">
				{!controller.candidatesPopulated
					? 'Review to load available candidate paths. You can also enter an absolute target.'
					: candidates.length === 0
						? 'No known absolute path matches this change. Enter an absolute target, then review again.'
						: 'Only known absolute targets are listed.'}
			</p>
			<Dropdown<string>
				dropdownItems={dropdownItems}
				orderedKeys={candidates}
				selectedKey={candidates.includes(view.pathInput) ? view.pathInput : ''}
				onChange={candidate => {
					controller.setTargetPath(view.file.id, candidate);
				}}
				title="Target path"
				placeholderLabel="Select an absolute target"
				filterDisabled={false}
				inlineMenu
				disabled={busy || candidates.length === 0}
			/>
			<label htmlFor={inputID} className="block text-xs font-medium">
				Absolute target override
			</label>
			<input
				id={inputID}
				className={`input input-sm w-full rounded-lg font-mono text-xs ${valid ? '' : 'input-warning'}`}
				value={draft}
				disabled={busy}
				spellCheck={false}
				aria-invalid={!valid}
				onChange={event => {
					setDraft(event.currentTarget.value);
				}}
				onBlur={commit}
				onKeyDown={event => {
					if (event.key === 'Enter') {
						event.preventDefault();
						commit();
					}
				}}
			/>
			<p className={valid ? 'text-base-content/60 text-xs' : 'text-warning text-xs'}>
				{valid
					? 'Blur or Enter saves the target. Changing the target starts a new review scope.'
					: 'An absolute literal path is required. Relative paths, roots, and patterns are not submitted.'}
			</p>
		</div>
	);
}

function FileCard({
	view,
	controller,
	focused,
}: {
	view: DiffApplyFileView;
	controller: DiffApplyController;
	focused: boolean;
}) {
	const ref = useRef<HTMLElement | null>(null);
	const busy = controller.busy !== null;
	const complete = isDiffApplyOutcomeComplete(view.status);
	const reviewed = Boolean(view.reviewOutcome || view.applyOutcome || Object.keys(view.hunkOutcomes).length > 0);
	const path =
		view.applyOutcome?.resolvedTargetPath ||
		view.reviewOutcome?.resolvedTargetPath ||
		view.targetPath ||
		getDiffPathForFile(view.file) ||
		'Target path unresolved';
	const pendingHunkCount = complete ? 0 : view.file.hunks.filter(hunk => !view.hunkOutcomes[hunk.id]).length;
	const diagnostics = uniqueDiagnostics([
		...view.file.diagnostics,
		...(view.reviewOutcome?.diagnostics ?? []),
		...(view.applyOutcome?.diagnostics ?? []),
	]);

	useEffect(() => {
		if (!focused) {
			return;
		}
		const frame = window.requestAnimationFrame(() => {
			ref.current?.focus({ preventScroll: true });
			ref.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
		});
		return () => {
			window.cancelAnimationFrame(frame);
		};
	}, [focused]);

	return (
		<section
			ref={ref}
			tabIndex={-1}
			className={`space-y-3 rounded-xl border p-3 ${diffStatusTint(view.status)}`}
			aria-busy={controller.busy?.activeFileIDs.includes(view.file.id)}
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 flex-1">
					<p className="text-xs">
						{view.status.replaceAll('-', ' ')} · {view.file.kind}
					</p>
					<h3 className="mt-1 font-mono text-sm font-medium break-all">{path}</h3>
					{view.file.hunks.length > 0 ? (
						<output className="text-base-content/70 mt-1 block text-xs">
							{view.completedHunkCount} complete out of {view.file.hunks.length}
							{' · '}
							{view.alreadyAppliedHunkCount} already applied
						</output>
					) : null}
				</div>
				<div className="flex shrink-0 gap-2">
					<button
						type="button"
						className="btn btn-xs rounded-lg"
						disabled={busy}
						onClick={() => {
							void controller.reviewFile(view.file.id, reviewed);
						}}
					>
						{reviewed ? 'Re-review file' : 'Review file'}
					</button>
					<button
						type="button"
						className="btn btn-primary btn-xs rounded-lg"
						disabled={busy || complete || !view.canApplyDirectly}
						title={
							view.canApply
								? 'Apply this backend-reviewed change.'
								: view.hasExplicitTarget
									? 'Submit this explicitly targeted change to the backend.'
									: 'Review this change before applying it.'
						}
						onClick={() => {
							void controller.applyFile(view.file.id);
						}}
					>
						{complete ? 'Applied' : 'Apply remaining'}
					</button>
				</div>
			</div>

			<LazyPanel summary="Target path">
				{() => <TargetPathPanel key={view.pathInput} view={view} controller={controller} />}
			</LazyPanel>

			{view.file.hunks.length > 0 ? (
				<LazyPanel
					summary={
						<span className={pendingHunkCount > 0 ? 'text-warning' : ''}>
							Inspect hunks
							{pendingHunkCount > 0 ? ` · ${pendingHunkCount} review pending` : ''}
						</span>
					}
				>
					{() => <HunkPanel key={view.fingerprint} view={view} controller={controller} />}
				</LazyPanel>
			) : null}

			<LazyPanel summary="File patch source">
				{() => (
					<pre className="app-bg-code app-text-code max-h-80 overflow-auto p-2 text-xs whitespace-pre">
						<code>{view.file.sourceText}</code>
					</pre>
				)}
			</LazyPanel>

			<OutcomeNotice label="Review" outcome={view.reviewOutcome} />
			<OutcomeNotice label="Apply" outcome={view.applyOutcome} />
			{renderDiagnosticsPanel({ title: 'Diagnostics', diagnostics })}
		</section>
	);
}

export function DiffApplyModal({ isOpen, onClose, controller, focusFileID }: DiffApplyModalProps) {
	if (!isOpen) {
		return null;
	}

	const completed = controller.appliedFileCount + controller.alreadyAppliedFileCount;
	const outcomeLabel = getDiffOutcomeSummaryLabel(getDiffControllerOutcomeSummary(controller), false);

	return (
		<ModalDialog isOpen onClose={onClose} data-local-shortcuts="true">
			<div className="modal-box bg-base-100 flex h-[min(90dvh,60rem)] w-11/12 max-w-5xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Patch details"
					description={`${completed} complete out of ${controller.files.length} file changes`}
					onClose={onClose}
				/>
				<div className="shrink-0 border-b px-4 py-2">
					<label className="flex items-center gap-2 text-xs">
						<input
							type="checkbox"
							className="checkbox checkbox-xs"
							checked={controller.strict}
							disabled={controller.busy !== null}
							onChange={event => {
								controller.setStrict(event.currentTarget.checked);
							}}
						/>
						Strict backend matching
					</label>
					<p className="text-base-content/60 mt-1 text-xs">Changing matching options starts a new review scope.</p>
					{controller.busy ? (
						<div className="mt-2 flex items-center justify-between gap-2">
							<output className="text-xs" aria-live="polite">
								{controller.busy.stopping ? 'Stopping remaining work' : controller.busy.kind.replaceAll('-', ' ')}{' '}
								{controller.busy.completed}/{controller.busy.total}
							</output>
							<button
								type="button"
								className="btn btn-xs rounded-lg"
								disabled={controller.busy.stopping}
								onClick={controller.cancel}
							>
								Stop remaining
							</button>
						</div>
					) : null}
				</div>

				<DiffStatusList
					items={controller.files}
					itemKey={view => view.file.id}
					status={view => view.status}
					initialItemKey={focusFileID}
					label="File change status"
					className="flex-1"
					renderItem={view => <FileCard view={view} controller={controller} focused={view.file.id === focusFileID} />}
				/>

				{controller.patchDiagnostics.length > 0 ? (
					<div className="max-h-28 shrink-0 overflow-auto border-t px-4 py-2">
						{renderDiagnosticsPanel({ title: 'Patch notes', diagnostics: controller.patchDiagnostics })}
					</div>
				) : null}

				<ModalActions>
					<button type="button" className="btn rounded-xl" onClick={onClose}>
						Close
					</button>
					<button
						type="button"
						className="btn rounded-xl"
						disabled={controller.busy !== null || controller.files.length === 0}
						onClick={() => {
							void controller.reviewAll(controller.hasReviewResult || completed > 0);
						}}
					>
						{controller.hasReviewResult || completed > 0 ? 'Re-review all' : 'Review all'}
					</button>
					<button
						type="button"
						className="btn btn-primary rounded-xl"
						disabled={controller.busy !== null || controller.submittableFileCount === 0}
						onClick={() => {
							void controller.applyReady();
						}}
					>
						{controller.submittableFileCount > 0
							? `Apply remaining (${controller.submittableFileCount})`
							: outcomeLabel}
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
