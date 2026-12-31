import type { SubmitEventHandler } from 'react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { LuCrosshair, LuHistory, LuSend, LuTriangleAlert, LuX } from 'react-icons/lu';

import { useMenuStore } from '@ariakit/react';

import { focusTextInputAtEnd } from '@/appsdk/app/lib/focus_input';
import { useEnterSubmit } from '@/appsdk/app/hooks/use_enter_submit';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/spec/attachment';
import { ComposerAttachmentControls } from '@/appsdk/contexts/components/attachmentcomposer/composer_attachment_controls';
import { useComposerAttachments } from '@/appsdk/contexts/components/attachmentcomposer/hooks/use_attachment_draft';

import type { IncludePreviousMessages } from '@/appsdk/models/spec/model';
import { AdvancedParamsModal } from '@/appsdk/models/components/modelcomposer/advanced_params_modal';
import { PreviousMessagesDropdown } from '@/appsdk/models/components/modelcomposer/history_scope_dropdown';

import type { useSessionModelPreferencesState } from '@/appsdk/sessions/hooks/use_session_model_preferences';
import { SessionModelControls } from '@/appsdk/sessions/components/modelcomposer/session_model_controls';

import type { DiagramSession, DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import type { DiagramRenderFailure, DiagramSource } from '@/diagrams/spec';
import { diagramWarningSurfaceClassName } from '@/diagrams/components/diagram_surface_styles';
import { DiagramFormatPicker } from '@/diagrams/composer/format_picker';
import { FORMAT_DEFINITIONS } from '@/diagrams/lib/formats';
import { diagramHasManualChanges, diagramSessionLocked } from '@/diagrams/session/diagram_session';
import { buildDiagramSubmission, invalidDiagramAttachments } from '@/diagrams/session/submission';

export interface DiagramComposerHandle {
	focus(): void;
	openAttachments(): void;
	applyDrop(payload: AttachmentsDroppedPayload): boolean;
	repair(document: DiagramSource, error: DiagramRenderFailure): void;
}

interface DiagramComposerProps {
	document: DiagramSession;
	state: DiagramSessionSnapshot;
	active: boolean;
	visible: boolean;
	onSubmissionStarted: () => void;
	onSubmissionFailed: () => void;
	onDraftChange: (hasDraft: boolean) => void;
	preferences: ReturnType<typeof useSessionModelPreferencesState>;
}

function historyLabel(value: IncludePreviousMessages): string {
	return value === 'all' ? 'All' : value === 0 ? 'Current only' : `Last ${value}`;
}

function HistoryControl({
	value,
	onChange,
	disabled,
}: {
	value: IncludePreviousMessages;
	onChange: (value: IncludePreviousMessages) => void;
	disabled: boolean;
}) {
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState(value);

	return (
		<>
			<HoverTip content="Choose diagram request history">
				<button
					type="button"
					className={actionTriggerChipButtonClasses}
					disabled={disabled}
					onClick={() => {
						setDraft(value);
						setOpen(true);
					}}
				>
					<ActionTriggerChipContent
						icon={<LuHistory size={14} />}
						label={`History: ${historyLabel(value)}`}
						open={open}
					/>
				</button>
			</HoverTip>

			<ModalConfirmDialog
				isOpen={open}
				onClose={() => {
					setOpen(false);
				}}
				title="Diagram request history"
				confirmLabel="Apply"
				onConfirm={() => {
					onChange(draft);
				}}
			>
				<PreviousMessagesDropdown value={draft} setValue={setDraft} />

				<p className="text-base-content/60 mt-3 text-xs">
					Current only always sends the working source. Other scopes include the source automatically after manual
					changes.
				</p>
			</ModalConfirmDialog>
		</>
	);
}

export const DiagramComposer = forwardRef<DiagramComposerHandle, DiagramComposerProps>(function DiagramComposer(
	{ document, state, active, visible, onSubmissionStarted, onSubmissionFailed, onDraftChange, preferences },
	ref
) {
	const input = useRef<HTMLTextAreaElement>(null);
	const attachmentButton = useRef<HTMLButtonElement>(null);
	const attachmentMenu = useMenuStore({
		placement: 'top-start',
		focusLoop: true,
	});

	const [sendFull, setSendFull] = useState(false);
	const [settingsOpen, setSettingsOpen] = useState(false);

	const initializedPreferences = useRef(false);
	const submitting = useRef(false);
	const activeRef = useRef(active);

	useLayoutEffect(() => {
		activeRef.current = active;
	}, [active]);

	const focus = useCallback(() => {
		window.requestAnimationFrame(() => {
			if (activeRef.current && input.current?.getClientRects().length) {
				focusTextInputAtEnd(input.current);
			}
		});
	}, []);

	const locked = diagramSessionLocked(state) || Boolean(state.historicalID);

	const attachments = useComposerAttachments({
		isBusy: state.modelBusy,
		isInputLocked: locked,
		focusEditorAtEnd: focus,
	});

	const hasDraft =
		attachments.attachments.length > 0 ||
		attachments.directoryGroups.length > 0 ||
		attachments.removedStandaloneAttachments.length > 0;

	useLayoutEffect(() => {
		onDraftChange(hasDraft);
	}, [hasDraft, onDraftChange]);

	const { modelOptionsLoaded, restoreSessionConfiguration, setIncludePreviousMessages } = preferences;

	useEffect(() => {
		if (initializedPreferences.current || !modelOptionsLoaded || (state.phase !== 'draft' && state.phase !== 'ready')) {
			return;
		}

		initializedPreferences.current = true;

		if (state.configuration) {
			restoreSessionConfiguration({
				...state.configuration,
				history: state.configuration.history ?? {
					includePreviousUserTurns: 3,
				},
			});
		} else {
			setIncludePreviousMessages(3);
		}
	}, [modelOptionsLoaded, restoreSessionConfiguration, setIncludePreviousMessages, state.configuration, state.phase]);

	useEffect(() => {
		if (!active || !visible) {
			attachmentMenu.hide();
		}
	}, [active, attachmentMenu, visible]);

	const invalidAttachments = invalidDiagramAttachments(attachments.attachments);
	const converting = Boolean(state.targetFormat && state.targetFormat !== state.working.format);
	const composerNotices = [
		...(invalidAttachments ? ['Remove unreadable or oversized attachments before sending.'] : []),
		...(state.history.protocolError ? [state.history.protocolError] : []),
	];

	const fullRequired =
		preferences.includePreviousMessages === 0 ||
		diagramHasManualChanges(state) ||
		converting ||
		Boolean(state.history.invalid || state.history.protocolError);

	const canSend =
		active &&
		visible &&
		!locked &&
		modelOptionsLoaded &&
		Boolean(preferences.selectedModel.model) &&
		!invalidAttachments &&
		(Boolean(state.prompt.trim()) || converting);

	const send = async (repair?: { document: DiagramSource; error: DiagramRenderFailure }) => {
		if (submitting.current || !active || locked || invalidAttachments || (!repair && !canSend)) {
			return;
		}

		submitting.current = true;

		try {
			const current = document.getSnapshot();

			const source = repair?.document ?? current.working;
			const format = repair ? source.format : (current.targetFormat ?? source.format);

			const request = repair
				? 'Repair the supplied diagram source using the exact parser error. Preserve its intended meaning.'
				: current.prompt.trim() ||
					`Convert the diagram to ${FORMAT_DEFINITIONS[format].label}. Preserve its meaning and relationships.`;

			const capturedDraft = attachments.captureAttachmentDraft();

			const submission = buildDiagramSubmission({
				model: preferences.modelOptions,
				document: source,
				targetFormat: format,
				request,
				latestVersion: current.history.versions.at(-1),
				selection: repair ? undefined : current.selection,
				sendFull: fullRequired || sendFull || Boolean(repair),
				attachments: repair ? [] : capturedDraft.attachments,
				handles: repair ? [] : current.handles,
				parserError: repair?.error.message,
			});

			const retainedPrompt = current.prompt;
			const retainedHandles = current.handles;

			const pending = document.submit(submission, request);

			onSubmissionStarted();

			const accepted = await pending;

			if (!accepted) {
				onSubmissionFailed();
				return;
			}

			if (!repair) {
				attachments.clearAttachments();
				setSendFull(false);
			} else {
				document.setPrompt(retainedPrompt);

				if (retainedHandles.length > 0) {
					document.reportError(
						new Error(
							'Previously captured attachments were not included in the repair request. Reattach them if needed.'
						)
					);
				}
			}
		} catch (cause) {
			document.reportError(cause);
			onSubmissionFailed();
		} finally {
			submitting.current = false;
		}
	};

	useImperativeHandle(ref, () => ({
		focus,

		openAttachments() {
			if (locked) {
				return;
			}

			attachmentButton.current?.focus({ preventScroll: true });
			attachmentMenu.show();
		},

		applyDrop(payload) {
			if (locked || submitting.current) {
				return false;
			}

			return attachments.applyAttachmentsDrop(payload);
		},

		repair(source, error) {
			void send({ document: source, error });
		},
	}));

	const { formRef, onKeyDown } = useEnterSubmit({
		isBusy: () => locked || submitting.current,
		canSubmit: () => canSend,
	});

	const submit: SubmitEventHandler<HTMLFormElement> = event => {
		event.preventDefault();
		void send();
	};

	const target = state.selection;

	return (
		<div className="bg-base-200 flex w-full min-w-0 flex-col overflow-hidden">
			<fieldset
				disabled={locked || !modelOptionsLoaded}
				className="app-scrollbar-thin mx-1 flex min-w-0 shrink-0 items-center gap-1 overflow-x-auto border-0 p-1 xl:mx-2"
				aria-label="Diagram request settings"
			>
				<DiagramFormatPicker
					format={state.working.format}
					targetFormat={state.targetFormat}
					hasSource={Boolean(state.working.source.trim())}
					onChange={format => {
						document.setTargetFormat(format);
					}}
					disabled={locked}
				/>

				<SessionModelControls
					context={preferences}
					onOpenModelSettings={() => {
						setSettingsOpen(true);
					}}
					settingsDisabled={locked}
					showTemperature={false}
					className="shrink-0"
				/>

				<HistoryControl
					value={preferences.includePreviousMessages}
					onChange={preferences.setIncludePreviousMessages}
					disabled={locked}
				/>
			</fieldset>

			<form ref={formRef} onSubmit={submit} noValidate className="mx-1 flex min-h-0 min-w-0 flex-col">
				<div className="bg-base-100 border-base-200 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border">
					{(target || converting) && (
						<div className="flex min-w-0 flex-wrap items-center gap-1 px-2 pt-1 text-xs">
							{target ? (
								<div className="bg-base-200 flex min-w-0 items-center gap-1 rounded-2xl px-2 py-0.5">
									<LuCrosshair size={13} />

									<span className="max-w-40 truncate" title={target.label}>
										{target.label}
									</span>

									{target.lineRange ? <span className="text-base-content/60">L{target.lineRange[0]}</span> : null}

									<button
										type="button"
										className="btn btn-ghost btn-xs btn-circle text-error size-5 min-h-0 p-0"
										aria-label="Remove diagram target"
										onClick={() => {
											document.selectTarget(null);
										}}
									>
										<LuX size={13} />
									</button>
								</div>
							) : null}

							{converting ? <span className="text-base-content/60">Conversion creates a new version.</span> : null}
						</div>
					)}

					<textarea
						ref={input}
						className="app-scrollbar-thin min-h-18 w-full resize-none overflow-y-auto overscroll-contain bg-transparent px-3 py-2 text-sm/5 outline-none"
						rows={3}
						aria-label="Diagram request"
						placeholder={
							converting ? 'Optional conversion instructions...' : 'Describe a diagram or ask for a change...'
						}
						autoCorrect="off"
						autoCapitalize="off"
						spellCheck={false}
						value={state.prompt}
						readOnly={!active || !visible || locked}
						tabIndex={active && visible ? 0 : -1}
						onChange={event => {
							document.setPrompt(event.currentTarget.value);
						}}
						onKeyDown={onKeyDown}
					/>

					{composerNotices.length > 0 ? (
						<div className="space-y-1 px-2 pt-1 pb-2" aria-label="Diagram request notices">
							{composerNotices.map((notice, index) => (
								<output
									key={`${notice}:${index}`}
									className={`${diagramWarningSurfaceClassName} flex items-start gap-2 px-2 py-1.5 text-xs`}
								>
									<LuTriangleAlert className="text-warning mt-px shrink-0" size={14} aria-hidden="true" />
									<span className="min-w-0 wrap-break-word">{notice}</span>
								</output>
							))}
						</div>
					) : null}

					<div className="border-base-content/10 flex min-w-0 items-center gap-2 border-t p-1 text-xs">
						<div className="app-scrollbar-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
							<ComposerAttachmentControls
								draft={attachments}
								store={attachmentMenu}
								buttonRef={attachmentButton}
								onFocusInput={focus}
								disabled={locked || !active || !visible}
								handles={state.handles}
								removedHandles={state.removedHandles}
								onRemoveHandle={handle => {
									document.removeHandle(handle);
								}}
								onRestoreHandles={handles => {
									document.restoreHandles(handles);
								}}
								onClearHandles={() => {
									document.clearHandles();
								}}
							/>
						</div>

						<HoverTip
							placement="top"
							content={
								fullRequired
									? 'The full source is required for this request.'
									: 'Include the full source in this request.'
							}
						>
							<div className="app-text-neutral bg-base-200/70 hover:bg-base-300/80 flex h-7 min-h-0 min-w-0 shrink-0 items-center gap-1.5 overflow-hidden rounded-full border border-transparent p-1 text-left whitespace-nowrap normal-case shadow-none transition-colors">
								<input
									type="checkbox"
									className="toggle toggle-xs"
									aria-label="Include full diagram source"
									checked={fullRequired || sendFull}
									disabled={fullRequired || locked}
									onChange={event => {
										setSendFull(event.currentTarget.checked);
									}}
								/>
								<span>Send full</span>
							</div>
						</HoverTip>

						<HoverTip content={converting ? 'Convert diagram' : 'Send request'} placement="left">
							<button
								type="submit"
								className="btn btn-sm btn-neutral btn-circle shrink-0 p-0 shadow-none"
								disabled={!canSend}
								aria-label={converting ? 'Convert diagram' : 'Send diagram request'}
							>
								<LuSend size={18} />
							</button>
						</HoverTip>
					</div>
				</div>
			</form>

			<AdvancedParamsModal
				isOpen={settingsOpen && active && visible && !locked}
				onClose={() => {
					setSettingsOpen(false);
				}}
				currentModel={preferences.selectedModel}
				modelPreferences={preferences}
				onSave={preferences.applyAdvancedModel}
			/>
		</div>
	);
});
