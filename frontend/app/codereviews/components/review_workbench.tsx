import type { SubmitEventHandler } from 'react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { LuCrosshair, LuSend, LuX } from 'react-icons/lu';

import { useMenuStore } from '@ariakit/react';

import { focusTextInputAtEnd } from '@/appsdk/app/lib/focus_input';
import { useEnterSubmit } from '@/appsdk/app/hooks/use_enter_submit';
import { diffLocationLabel } from '@/appsdk/app/components/diff/unified_diff';
import { MarkdownContent } from '@/appsdk/app/components/markdown/presets/readonly';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/spec/attachment';
import { ComposerAttachmentControls } from '@/appsdk/contexts/components/attachmentcomposer/composer_attachment_controls';
import { useComposerAttachments } from '@/appsdk/contexts/components/attachmentcomposer/hooks/use_attachment_draft';

import { AdvancedParamsModal } from '@/appsdk/models/components/modelcomposer/advanced_params_modal';

import { hasInvalidComposerAttachments } from '@/appsdk/sessions/lib/isolated_message';
import type { SessionModelPreferencesController } from '@/appsdk/sessions/hooks/use_session_model_preferences';
import { SessionModelControls } from '@/appsdk/sessions/components/modelcomposer/session_model_controls';

import type { ReviewDocument, ReviewDocumentSnapshot } from '@/codereviews/session/review_document';
import type { ReviewAIAnswer, ReviewAIKind, ReviewTarget } from '@/codereviews/spec';
import { ReviewInstructions } from '@/codereviews/components/review_instructions';
import { planReviewPass } from '@/codereviews/lib/review_pass';

export interface ReviewWorkbenchRequest {
	kind: ReviewAIKind;
	path?: string;
	hunkID?: string;
	target?: ReviewTarget;
	selectedStagedIDs?: string[];
}

export interface ReviewWorkbenchHandle {
	focus(): void;
	openAttachments(): void;
	openTemplates(): void;
	applyDrop(payload: AttachmentsDroppedPayload): boolean;
	prepare(request: ReviewWorkbenchRequest): void;
}

interface ReviewWorkbenchProps {
	document: ReviewDocument;
	state: ReviewDocumentSnapshot;
	preferences: SessionModelPreferencesController;
	path: string;
	active: boolean;
	visible: boolean;
	onDirtyChange: (dirty: boolean) => void;
	onStarted: () => void;
	onReveal: () => void;
	onStageAnswer: (answer: ReviewAIAnswer) => void;
	onUseSummary: (answer: ReviewAIAnswer) => void;
}

const labels: Record<ReviewAIKind, string> = {
	full: 'Review full diff',
	file: 'Review current file',
	hunk: 'Review selected hunk',
	summary: 'Summary',
	ask: 'Ask AI',
	'staged-summary': 'Draft staged summary',
};

export const ReviewWorkbench = forwardRef<ReviewWorkbenchHandle, ReviewWorkbenchProps>(function ReviewWorkbench(
	{
		document,
		state,
		preferences,
		path,
		active,
		visible,
		onDirtyChange,
		onStarted,
		onReveal,
		onStageAnswer,
		onUseSummary,
	},
	ref
) {
	const [request, setRequest] = useState<ReviewWorkbenchRequest>({ kind: 'full' });
	const [text, setText] = useState('');
	const [settings, setSettings] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [confirmParts, setConfirmParts] = useState<number>();

	const input = useRef<HTMLTextAreaElement>(null);
	const attachmentButton = useRef<HTMLButtonElement>(null);
	const templateButton = useRef<HTMLButtonElement>(null);
	const activeRef = useRef(active);
	const pending = useRef(false);
	const initialized = useRef(false);

	const attachmentMenu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const templateMenu = useMenuStore({ placement: 'top-start', focusLoop: true });

	const session = state.session;
	const board = state.board;

	const locked = Boolean(
		submitting ||
		state.acting ||
		state.sourceBusy ||
		state.conflict ||
		state.pass ||
		state.loading ||
		board?.pendingOperation ||
		session.busy ||
		session.modelBusy ||
		session.recovery ||
		session.awaitingExecutionID ||
		!['draft', 'ready'].includes(session.phase)
	);

	useLayoutEffect(() => {
		activeRef.current = active;
	}, [active]);

	const focus = useCallback(() => {
		requestAnimationFrame(() => {
			if (activeRef.current && input.current?.getClientRects().length) {
				focusTextInputAtEnd(input.current);
			}
		});
	}, []);

	const attachments = useComposerAttachments({
		isBusy: session.modelBusy,
		isInputLocked: locked,
		focusEditorAtEnd: focus,
	});

	const { modelOptionsLoaded, restoreSessionConfiguration, setIncludePreviousMessages } = preferences;

	useEffect(() => {
		if (initialized.current || !modelOptionsLoaded || !['ready', 'draft'].includes(session.phase)) {
			return;
		}

		initialized.current = true;

		if (session.configuration) {
			restoreSessionConfiguration({
				...session.configuration,
				history: session.configuration.history ?? {
					includePreviousUserTurns: 3,
				},
			});
		} else {
			setIncludePreviousMessages(3);
		}
	}, [
		modelOptionsLoaded,
		restoreSessionConfiguration,
		session.configuration,
		session.phase,
		setIncludePreviousMessages,
	]);

	const hasDraft = Boolean(
		text.trim() ||
		request.target ||
		attachments.attachments.length > 0 ||
		attachments.directoryGroups.length > 0 ||
		attachments.removedStandaloneAttachments.length > 0
	);

	useLayoutEffect(() => {
		onDirtyChange(hasDraft);
	}, [hasDraft, onDirtyChange]);

	useEffect(() => {
		if (!active || !visible || locked) {
			attachmentMenu.hide();
			templateMenu.hide();
		}
	}, [active, attachmentMenu, locked, templateMenu, visible]);

	useImperativeHandle(ref, () => ({
		focus,
		openAttachments() {
			if (!locked) {
				attachmentButton.current?.focus({ preventScroll: true });
				attachmentMenu.show();
			}
		},
		openTemplates() {
			if (!locked) {
				templateButton.current?.focus({ preventScroll: true });
				templateMenu.show();
			}
		},
		applyDrop(payload) {
			if (locked || pending.current) {
				return false;
			}

			return attachments.applyAttachmentsDrop(payload);
		},
		prepare(next) {
			if (!locked) {
				setRequest(next);
				focus();
			}
		},
	}));

	const invalid = hasInvalidComposerAttachments(attachments.attachments);

	const canSend = Boolean(
		active &&
		visible &&
		board &&
		!locked &&
		preferences.modelOptionsLoaded &&
		preferences.hasRunnableModel &&
		preferences.selectedModel.model &&
		!invalid &&
		(request.kind !== 'ask' || text.trim()) &&
		(request.kind !== 'hunk' || request.hunkID)
	);

	const send = async (approvedParts?: number) => {
		if (!canSend || pending.current || !board) {
			return;
		}

		try {
			const plan = planReviewPass({
				board,
				model: preferences.modelOptions,
				kind: request.kind,
				path: request.path ?? path,
				hunkID: request.hunkID,
				request: text,
			});

			if (plan.length > 1 && approvedParts !== plan.length) {
				setConfirmParts(plan.length);
				return;
			}
		} catch (cause) {
			document.reportError(cause);
			return;
		}

		setConfirmParts(undefined);

		pending.current = true;
		setSubmitting(true);

		const capturedText = text;
		const capturedRequest = request;
		const capturedAttachments = attachments.captureAttachmentDraft();

		try {
			const submission = document.send({
				model: preferences.modelOptions,
				request: capturedText,
				kind: capturedRequest.kind,
				path: capturedRequest.path ?? path,
				hunkID: capturedRequest.hunkID,
				target: capturedRequest.target,
				selectedStagedIDs: capturedRequest.selectedStagedIDs,
				attachments: capturedAttachments.attachments,
			});

			onStarted();

			await submission;

			if (capturedRequest.kind !== 'staged-summary') {
				setText('');
				attachments.clearAttachments();
			}

			setRequest({ kind: 'ask' });

			if (capturedRequest.kind === 'ask' || capturedRequest.kind === 'staged-summary') {
				onReveal();
			}
		} catch {
			onReveal();
		} finally {
			pending.current = false;
			setSubmitting(false);
		}
	};

	const { formRef, onKeyDown } = useEnterSubmit({
		isBusy: () => pending.current || locked,
		canSubmit: () => canSend,
	});

	const submit: SubmitEventHandler<HTMLFormElement> = event => {
		event.preventDefault();
		void send();
	};

	const displayModes: ReviewAIKind[] = ['full', 'file', 'summary', 'ask'];

	if (request.kind === 'hunk') {
		displayModes.splice(2, 0, 'hunk');
	}

	if (request.kind === 'staged-summary') {
		displayModes.push('staged-summary');
	}

	return (
		<div className="bg-base-200 flex max-h-[70dvh] min-h-0 w-full min-w-0 flex-col">
			<fieldset
				className="app-scrollbar-thin mx-1 flex shrink-0 items-center gap-1 overflow-x-auto border-0 p-1"
				disabled={locked}
			>
				<select
					className="select select-xs bg-base-100 max-w-48 shrink-0 rounded-xl"
					value={request.kind}
					aria-label="AI review scope"
					onChange={event => {
						const kind = event.currentTarget.value as ReviewAIKind;

						setRequest(previous => ({
							kind,
							...(kind === 'hunk' ? { path: previous.path, hunkID: previous.hunkID } : {}),
							...(kind === 'ask' ? { target: previous.target } : {}),
						}));
					}}
				>
					{displayModes.map(kind => (
						<option key={kind} value={kind}>
							{labels[kind]}
						</option>
					))}
				</select>

				<SessionModelControls
					context={preferences}
					onOpenModelSettings={() => {
						setSettings(true);
					}}
					settingsDisabled={locked}
					showTemperature={false}
					className="ml-auto shrink-0"
				/>
			</fieldset>

			{state.answers.length > 0 ? (
				<div className="app-scrollbar-thin mx-1 mb-1 max-h-72 min-h-0 space-y-2 overflow-auto">
					{state.answers.map(answer => (
						<article key={answer.id} className="bg-base-100 border-base-content/10 rounded-xl border p-3 text-sm">
							<div className="text-base-content/60 mb-2 text-xs">
								{labels[answer.kind]}
								{answer.part && answer.part.total > 1 ? ` · Part ${answer.part.index}/${answer.part.total}` : ''}
								{' · '}
								{new Date(answer.createdAt).toLocaleString()}
							</div>

							<details className="mb-2 text-xs">
								<summary className="cursor-pointer">Your request</summary>
								<p className="mt-1 whitespace-pre-wrap">{answer.request}</p>
							</details>

							{answer.error ? <p className="text-warning mb-2 text-xs">{answer.error}</p> : null}

							<MarkdownContent
								documentID={`review-answer:${answer.id}`}
								text={answer.answer}
								isBusy={false}
								align="items-start text-left"
								collectDiffs={false}
							/>

							{answer.kind === 'ask' && answer.target && !answer.error ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs mt-2 rounded-lg"
									disabled={locked || answer.snapshotID !== board?.snapshot.id}
									onClick={() => {
										onStageAnswer(answer);
									}}
								>
									Stage as comment
								</button>
							) : null}

							{answer.kind === 'staged-summary' && !answer.error ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs mt-2 rounded-lg"
									disabled={locked || answer.snapshotID !== board?.snapshot.id}
									onClick={() => {
										onUseSummary(answer);
									}}
								>
									Use in review sheet
								</button>
							) : null}
						</article>
					))}
				</div>
			) : null}

			<form ref={formRef} onSubmit={submit} className="mx-1 flex min-h-0 min-w-0 flex-col" noValidate>
				<div className="bg-base-100 border-base-200 overflow-hidden rounded-2xl border">
					{request.target || request.kind === 'hunk' || request.kind === 'file' ? (
						<div className="flex min-w-0 flex-wrap items-center gap-1 px-2 pt-2 text-xs">
							<div className="bg-base-200 flex min-w-0 items-center gap-1 rounded-full px-2 py-1">
								<LuCrosshair size={13} />

								<span className="max-w-72 truncate">
									{request.target
										? diffLocationLabel(request.target.anchor)
										: `${request.path ?? path}${request.hunkID ? ` · ${request.hunkID}` : ''}`}
								</span>

								<button
									type="button"
									aria-label="Remove review target"
									className="btn btn-ghost btn-xs btn-circle text-error"
									disabled={locked}
									onClick={() => {
										setRequest({ kind: 'ask' });
									}}
								>
									<LuX size={13} />
								</button>
							</div>
						</div>
					) : null}

					{request.kind === 'staged-summary' ? (
						<p className="text-base-content/60 px-3 pt-2 text-xs">
							Only the selected staged comments are included. Attachments and previous turns are excluded.
						</p>
					) : null}

					<textarea
						ref={input}
						rows={3}
						value={text}
						spellCheck={false}
						autoCorrect="off"
						autoCapitalize="off"
						readOnly={!active || !visible || locked}
						tabIndex={active && visible ? 0 : -1}
						aria-label="AI review request"
						placeholder={
							request.kind === 'ask'
								? 'Ask about this change or verify a finding...'
								: 'Optional request. Choose review instructions below...'
						}
						className="app-scrollbar-thin min-h-18 w-full resize-none overflow-y-auto bg-transparent px-3 py-2 text-sm/5 outline-none"
						onChange={event => {
							setText(event.currentTarget.value);
						}}
						onKeyDown={onKeyDown}
					/>

					{invalid ? (
						<p className="text-warning px-3 py-1 text-xs">Remove unreadable or oversized attachments before sending.</p>
					) : null}

					<div className="border-base-content/10 flex min-w-0 items-center gap-2 border-t p-1">
						<div className="app-scrollbar-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-xs">
							<ReviewInstructions
								store={templateMenu}
								buttonRef={templateButton}
								selected={board?.instructions ?? []}
								onChange={instructions => {
									try {
										document.change(current => ({
											...current,
											instructions,
										}));
									} catch (cause) {
										document.reportError(cause);
									}
								}}
								disabled={locked || !active || !visible || request.kind === 'staged-summary'}
							/>

							<ComposerAttachmentControls
								draft={attachments}
								store={attachmentMenu}
								buttonRef={attachmentButton}
								onFocusInput={focus}
								disabled={locked || !active || !visible || request.kind === 'staged-summary'}
							/>
						</div>

						<HoverTip content={labels[request.kind]} placement="left">
							<button
								type="submit"
								className="btn btn-sm btn-neutral btn-circle shrink-0 p-0 shadow-none"
								disabled={!canSend}
								aria-label={labels[request.kind]}
							>
								<LuSend size={18} />
							</button>
						</HoverTip>
					</div>
				</div>
			</form>

			<ModalConfirmDialog
				isOpen={active && confirmParts !== undefined}
				title="Run a multi-part AI review?"
				message={
					`This review requires ${confirmParts ?? 0} sequential model requests. ` +
					'Each request can incur model usage. Supporting attachments are included in each part. ' +
					'Completed findings are kept if a later part fails.'
				}
				confirmLabel="Start review"
				onClose={() => {
					setConfirmParts(undefined);
				}}
				onConfirm={() => {
					const count = confirmParts;

					setConfirmParts(undefined);

					if (count) {
						void send(count);
					}
				}}
			/>

			<AdvancedParamsModal
				isOpen={settings && active && visible && !locked}
				onClose={() => {
					setSettings(false);
				}}
				currentModel={preferences.selectedModel}
				modelPreferences={preferences}
				onSave={preferences.applyAdvancedModel}
			/>
		</div>
	);
});
