import {
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import { LuSquarePen, LuTriangleAlert, LuX } from 'react-icons/lu';

import { workflowSessionAppAPI as api } from '@/appsdk/app/spec/appapi';
import { useMediaQuery } from '@/appsdk/app/hooks/use_media_query';
import type { SourceCodeEditorHandle } from '@/appsdk/app/components/codeeditor/source_code_editor';
import { EdgePanel } from '@/appsdk/app/components/edgepanel/edge_panel';
import { useBottomEdgePanelOverlayTail } from '@/appsdk/app/components/edgepanel/use_edge_panel_overlay_tail';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { ResourceError } from '@/appsdk/app/components/patterns/resource_error';

import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/spec/attachment';

import { ModelEdgePanelStatusTip } from '@/appsdk/models/components/model_edge_panel_status_tip';

import { SessionTurnState } from '@/appsdk/sessions/spec/base';
import {
	WorkflowExecutionOutcomeKind,
	WorkflowExecutionState,
	WorkflowResponseControlKind,
} from '@/appsdk/sessions/spec/workflow';
import { scopedRuntimeActions } from '@/appsdk/sessions/lib/runtime_action_scope';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { controlRuntimeResponse } from '@/appsdk/sessions/lib/runtime_commands';
import {
	foregroundOwner,
	runtimeResponseActions,
	runtimeResponseTarget,
	selectedRuntimeResponse,
} from '@/appsdk/sessions/lib/runtime_presentation';
import { useSessionRuntimeSnapshot } from '@/appsdk/sessions/lib/session_runtime_store';
import { useSessionResponseStreamSnapshot } from '@/appsdk/sessions/hooks/use_response_stream_snapshot';
import { useSessionModelPreferencesState } from '@/appsdk/sessions/hooks/use_session_model_preferences';
import { WorkflowRuntimeControls } from '@/appsdk/sessions/components/runtime/workflow_runtime_controls';

import type { DiagramComposerHandle } from '@/diagrams/composer/diagram_composer';
import type { DiagramSession, DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import type { DiagramRenderFailure, DiagramSource } from '@/diagrams/spec';
import { DiagramCanvas } from '@/diagrams/components/diagram_canvas';
import { DiagramCodeActions, DiagramCodePanel } from '@/diagrams/components/diagram_code_panel';
import { diagramErrorSurfaceClassName, diagramSurfaceClassName } from '@/diagrams/components/diagram_surface_styles';
import { DiagramTimeline } from '@/diagrams/components/diagram_timeline';
import { DiagramComposer } from '@/diagrams/composer/diagram_composer';
import { diagramSourceDirty, displayedDiagram } from '@/diagrams/session/diagram_session';
import { DIAGRAM_SESSION_OWNER } from '@/diagrams/spec';

export interface DiagramWorkspaceHandle {
	focusComposer(): void;
	openAttachments(): void;
	save(): void;
	stop(): void;
	applyDrop(payload: AttachmentsDroppedPayload): boolean;
}

interface DiagramWorkspaceProps {
	document: DiagramSession;
	active: boolean;
	onStateChange: (state: DiagramSessionSnapshot, hasAttachmentDraft: boolean) => void;
}

interface InvalidEdit {
	source: DiagramSource;
	error: DiagramRenderFailure;
}

function selectedModelReasoningLabel(model: unknown): string | undefined {
	if (!model || typeof model !== 'object') {
		return undefined;
	}

	const value = (model as { reasoningLabel?: unknown }).reasoningLabel;

	if (typeof value !== 'string') {
		return undefined;
	}

	return value.trim() || undefined;
}

export const DiagramWorkspace = forwardRef<DiagramWorkspaceHandle, DiagramWorkspaceProps>(function DiagramWorkspace(
	{ document, active, onStateChange },
	ref
) {
	const state = useSyncExternalStore(document.subscribe, document.getSnapshot, document.getSnapshot);

	const runtime = useSessionRuntimeSnapshot(state.store);
	const preferences = useSessionModelPreferencesState();

	const modelName =
		preferences.selectedModel.modelDisplayName?.trim() ||
		preferences.selectedModel.logicalName?.trim() ||
		'Loading models…';
	const modelReasoningLabel = selectedModelReasoningLabel(preferences.selectedModel);

	const narrow = useMediaQuery('(max-width: 1050px)');
	const displayed = displayedDiagram(state);
	const hasCode = Boolean(displayed.source.trim());
	const hasVersions = state.history.versions.length > 0;
	const latestVersionID = state.history.versions.at(-1)?.id;

	const [leftOpen, setLeftOpen] = useState(() => !narrow && hasCode);
	const [rightOpen, setRightOpen] = useState(() => !narrow && hasVersions);
	const [composerOverride, setComposerOverride] = useState<boolean>();

	const [attachmentDraft, setAttachmentDraft] = useState(false);
	const [stopOpen, setStopOpen] = useState(false);
	const [codeImporting, setCodeImporting] = useState(false);
	const [invalidEdit, setInvalidEdit] = useState<InvalidEdit>();

	const editor = useRef<SourceCodeEditorHandle>(null);
	const composer = useRef<DiagramComposerHandle>(null);
	const composerPanelRef = useRef<HTMLDivElement | null>(null);

	const activeRef = useRef(active);

	const panelAvailability = useRef({
		code: hasCode,
		versions: hasVersions,
		latestVersionID,
	});

	// Collapse docked side sleeves before a narrow overlay layout paints.
	// This preserves the existing behavior without scheduling state changes
	// during render.
	useLayoutEffect(() => {
		if (!narrow) {
			return;
		}

		// oxlint-disable-next-line react/set-state-in-effect
		setLeftOpen(false);
		setRightOpen(false);
	}, [narrow]);

	// Close empty sleeves. On wide workspaces, reveal source and history when
	// they first become available. A newly validated version reveals both.
	useLayoutEffect(() => {
		const previous = panelAvailability.current;
		const latestVersionChanged = latestVersionID !== undefined && latestVersionID !== previous.latestVersionID;

		panelAvailability.current = {
			code: hasCode,
			versions: hasVersions,
			latestVersionID,
		};

		if (!hasCode) {
			// oxlint-disable-next-line react/set-state-in-effect
			setLeftOpen(false);
		}

		if (!hasVersions) {
			setRightOpen(false);
		}

		// The two side sleeves are opposing overlays on narrow workspaces.
		// Do not auto-open both and make one inaccessible behind the other.
		if (narrow) {
			return;
		}

		if (hasCode && (!previous.code || latestVersionChanged)) {
			setLeftOpen(true);
		}

		if (hasVersions && (!previous.versions || latestVersionChanged)) {
			setRightOpen(true);
		}
	}, [hasCode, hasVersions, latestVersionID, narrow]);

	const empty = !state.working.source.trim() && state.history.versions.length === 0 && !state.history.invalid;

	const composerOpen = composerOverride ?? Boolean(empty || state.prompt.trim());

	const composerOverlaySheetTail = useBottomEdgePanelOverlayTail(composerPanelRef, `${active}:${composerOpen}`);

	const response = selectedRuntimeResponse(runtime);
	const sidePanelWidth = narrow ? 'min(18rem, 80vw)' : 'clamp(18rem, 22vw, 25rem)';

	const executionID = foregroundOwner(runtime);

	const execution = runtime.executions.find(item => item.executionID === executionID);

	const streamMessage = response
		? state.store?.getMessageForResponse(response.executionID, response.workItemID)
		: undefined;

	const stream = useSessionResponseStreamSnapshot(
		streamMessage ? state.store?.getStreamSourceForMessage(streamMessage.id) : undefined,
		active && state.modelBusy
	);

	useLayoutEffect(() => {
		activeRef.current = active;
	}, [active]);

	useEffect(() => {
		let current = true;

		queueMicrotask(() => {
			if (current) {
				void document.load();
			}
		});

		return () => {
			current = false;
		};
	}, [document]);

	useLayoutEffect(() => {
		onStateChange(state, attachmentDraft);
	}, [attachmentDraft, onStateChange, state]);

	useEffect(() => {
		if (!state.selection || !leftOpen || !active) {
			return;
		}

		const { charRange, lineRange } = state.selection;

		if (charRange) {
			editor.current?.revealRange(charRange[0], charRange[1]);
		} else if (lineRange) {
			editor.current?.revealLines(lineRange[0], lineRange[1]);
		} else {
			editor.current?.clearHighlight();
		}
	}, [active, leftOpen, state.selection]);

	useEffect(() => {
		if (!state.selection) {
			editor.current?.clearHighlight();
		}
	}, [state.selection]);

	useEffect(() => {
		if (!leftOpen || !active) {
			return;
		}

		const frame = window.requestAnimationFrame(() => {
			editor.current?.requestMeasure();
		});

		return () => {
			window.cancelAnimationFrame(frame);
		};
	}, [active, leftOpen]);

	const openComposer = useCallback(() => {
		setComposerOverride(true);

		if (narrow) {
			setLeftOpen(false);
			setRightOpen(false);
		}

		window.requestAnimationFrame(() => {
			if (activeRef.current) {
				composer.current?.focus();
			}
		});
	}, [narrow]);

	const openCode = useCallback(
		(range?: [number, number], error = false, charRange?: [number, number]) => {
			setLeftOpen(true);

			if (narrow) {
				setRightOpen(false);
				setComposerOverride(false);
			}

			window.requestAnimationFrame(() => {
				if (!activeRef.current) {
					return;
				}

				editor.current?.requestMeasure();

				if (charRange) {
					editor.current?.revealRange(charRange[0], charRange[1], { focus: true, error });
				} else if (range) {
					editor.current?.revealLines(range[0], range[1], {
						focus: true,
						error,
					});
				} else {
					editor.current?.focus();
				}
			});
		},
		[narrow]
	);

	const openAttachments = useCallback(() => {
		openComposer();

		window.requestAnimationFrame(() => {
			if (activeRef.current) {
				composer.current?.openAttachments();
			}
		});
	}, [openComposer]);

	useImperativeHandle(ref, () => ({
		focusComposer: openComposer,
		openAttachments,

		save() {
			void document.save();
		},

		stop() {
			if (execution || response) {
				setStopOpen(true);
			}
		},

		applyDrop(payload) {
			const applied = composer.current?.applyDrop(payload) ?? false;

			if (applied) {
				setComposerOverride(true);
			}

			return applied;
		},
	}));

	const applyInvalid = (input: InvalidEdit) => {
		document.replaceWorking(input.source);

		openCode(input.error.line ? [input.error.line, input.error.line] : undefined, true);
	};

	const transportAction = async (action: () => Promise<unknown>) => {
		try {
			const view = state.store?.getSnapshot();

			if (!view || !view.hydrated || view.owner !== DIAGRAM_SESSION_OWNER || view.needsResync || view.closing) {
				throw new Error('The diagram response is no longer available.');
			}

			await action();
		} catch (cause) {
			document.reportError(cause);
			setComposerOverride(true);
		}
	};

	const stop = () => {
		const store = state.store;

		if (!store) {
			return;
		}

		const capturedExecutionID = execution?.executionID;
		const capturedTarget = response ? runtimeResponseTarget(store.sessionID, response) : undefined;

		void transportAction(async () => {
			if (capturedExecutionID) {
				const latest = store.getExecution(capturedExecutionID);

				if (!latest || latest.outcome) {
					return;
				}

				await runRuntimeCommand(
					store.sessionID,
					`cancel:${capturedExecutionID}`,
					id => ({
						meta: { id, expectedExecutionRevision: latest.revision },
						sessionID: store.sessionID,
						executionID: capturedExecutionID,
					}),
					command => api.cancelExecution(command),
					'Stop diagram generation'
				);

				return;
			}

			if (capturedTarget) {
				await controlRuntimeResponse(store, capturedTarget, WorkflowResponseControlKind.Cancel);
			}
		});
	};

	const pauseResponse = () => {
		const store = state.store;

		if (!store || !response) {
			return;
		}

		const target = runtimeResponseTarget(store.sessionID, response);

		void transportAction(() =>
			controlRuntimeResponse(
				store,
				target,
				response.state === SessionTurnState.Paused
					? WorkflowResponseControlKind.Resume
					: WorkflowResponseControlKind.Pause
			)
		);
	};

	const runtimeControls =
		state.store && (execution || response) ? (
			<WorkflowRuntimeControls
				execution={execution}
				response={response}
				actions={response ? runtimeResponseActions(runtime, response) : []}
				executionActions={execution ? scopedRuntimeActions(runtime, execution.executionID) : []}
				disabled={!active || Boolean(runtime.needsResync)}
				onCancelExecution={() => {
					setStopOpen(true);
				}}
				onStopResponse={() => {
					setStopOpen(true);
				}}
				onToggleResponsePause={pauseResponse}
				onToggleWorkflowPause={() => {}}
				onHoldAutomation={() => {
					if (response && state.store) {
						const store = state.store;

						void transportAction(() =>
							controlRuntimeResponse(
								store,
								runtimeResponseTarget(store.sessionID, response),
								WorkflowResponseControlKind.SetAutomationHold,
								{ continuationHold: true, enabled: true }
							)
						);
					}
				}}
				onResumeAutomation={() => {
					if (response && state.store) {
						const store = state.store;

						void transportAction(() =>
							controlRuntimeResponse(
								store,
								runtimeResponseTarget(store.sessionID, response),
								WorkflowResponseControlKind.SetAutomationHold,
								{ continuationHold: true, enabled: false }
							)
						);
					}
				}}
			/>
		) : undefined;

	const progress = state.recovery
		? 'Delivery not confirmed'
		: state.busy
			? 'Sending request'
			: state.validating
				? 'Validating diagram'
				: response?.state === SessionTurnState.Paused
					? 'Response paused'
					: execution?.state === WorkflowExecutionState.Paused
						? 'Workflow paused'
						: state.modelBusy
							? /\S/.test(stream.text)
								? 'Responding'
								: /\S/.test(stream.thinking)
									? 'Thinking'
									: response
										? 'Response active'
										: 'Waiting for response'
							: state.awaitingExecutionID
								? 'Waiting for response'
								: undefined;
	const progressIsActive =
		progress !== undefined &&
		progress !== 'Delivery not confirmed' &&
		progress !== 'Workflow paused' &&
		progress !== 'Response paused';

	const latestExecution = runtime.executions.at(-1);

	const executionFailure =
		latestExecution?.outcome?.kind === WorkflowExecutionOutcomeKind.Failed
			? latestExecution.outcome.error?.message || latestExecution.outcome.message || 'The diagram request failed.'
			: undefined;

	const message = state.error ?? state.notice ?? executionFailure;
	const messageIsError = state.error !== undefined || (state.notice === undefined && executionFailure !== undefined);

	if (state.phase === 'loading' && !state.store && !state.busy) {
		return (
			<div className="flex size-full items-center justify-center">
				<output className="flex items-center gap-2 text-sm">
					<span className="loading loading-dots loading-sm" />
					Opening diagram
				</output>
			</div>
		);
	}

	if ((state.phase === 'deleted' || state.phase === 'unavailable') && !state.store) {
		return (
			<div className="p-4">
				<ResourceError
					title="Diagram unavailable"
					error={new Error(state.error ?? 'The Session is unavailable.')}
					onRetry={() => document.retryConnection()}
				/>
			</div>
		);
	}

	return (
		<div className="relative flex size-full min-h-0 min-w-0 items-center overflow-hidden">
			<EdgePanel
				edge="left"
				mode={narrow ? 'overlay' : 'docked'}
				chromeMode="overlay"
				label="Diagram code"
				openLabel="Open code panel"
				closeLabel="Collapse code panel"
				open={leftOpen}
				sideWidth={sidePanelWidth}
				sideHeight="calc(100% - 1rem)"
				bodyClassName="p-1"
				startActions={<DiagramCodeActions document={document} state={state} onImportingChange={setCodeImporting} />}
				startActionsLabel="Diagram source actions"
				startOrientation="vertical"
				onOpenChange={next => {
					if (next) {
						openCode(state.selection?.lineRange, false, state.selection?.charRange);
					} else {
						setLeftOpen(false);
					}
				}}
			>
				<DiagramCodePanel document={document} state={state} editorRef={editor} importing={codeImporting} />
			</EdgePanel>

			<div
				className="relative grid h-full min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] overflow-hidden"
				style={{ gridTemplateRows: 'minmax(0, 1fr) fit-content(75%)' }}
			>
				<div
					className="relative col-start-1 row-start-1 box-border min-h-0 min-w-0 overflow-hidden p-2"
					style={
						composerOverlaySheetTail > 0 ? { paddingBottom: `calc(0.5rem + ${composerOverlaySheetTail}px)` } : undefined
					}
				>
					<DiagramCanvas
						document={document}
						state={state}
						onAskAI={openComposer}
						onEditCode={openCode}
						onRepair={(source, error) => {
							composer.current?.repair(source, error);
						}}
						onEditInvalid={(source, error) => {
							const input = { source, error };

							if (diagramSourceDirty(state)) {
								setInvalidEdit(input);
							} else {
								applyInvalid(input);
							}
						}}
					/>

					{message ? (
						<div
							role={messageIsError ? 'alert' : 'status'}
							style={
								composerOverlaySheetTail > 0 ? { bottom: `calc(1rem + ${composerOverlaySheetTail}px)` } : undefined
							}
							className={`${messageIsError ? diagramErrorSurfaceClassName : diagramSurfaceClassName} absolute inset-x-4 bottom-4 z-10 mx-auto flex max-w-2xl flex-wrap items-center gap-2 px-3 py-2 text-xs shadow-sm`}
						>
							{messageIsError ? (
								<LuTriangleAlert className="text-error mt-px shrink-0" size={14} aria-hidden="true" />
							) : null}
							<span className="min-w-0 flex-1 wrap-break-word">{message}</span>

							{state.recovery ? (
								<>
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => void document.checkDelivery(false)}
									>
										Check delivery
									</button>

									{state.canRetryOriginal ? (
										<button
											type="button"
											className="btn btn-neutral btn-xs rounded-lg"
											onClick={() => void document.checkDelivery(true)}
										>
											Retry original
										</button>
									) : null}
								</>
							) : state.phase === 'unavailable' ? (
								<button type="button" className="btn btn-xs rounded-lg" onClick={() => void document.retryConnection()}>
									Retry connection
								</button>
							) : state.error || state.notice ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs btn-circle"
									aria-label="Dismiss diagram notice"
									onClick={() => {
										document.dismissError();
									}}
								>
									<LuX size={14} />
								</button>
							) : null}
						</div>
					) : null}
				</div>

				<EdgePanel
					ref={composerPanelRef}
					edge="bottom"
					mode="overlay"
					chromeMode="overlay"
					maxExtent={narrow ? '75%' : '100%'}
					className="col-start-1 row-start-2"
					bodyClassName="pt-1"
					label="Diagram composer"
					openIcon={<LuSquarePen size={20} />}
					openLabel="Open composer"
					closeLabel="Hide composer"
					open={composerOpen}
					toggleTipOnRail
					toggleTip={
						<ModelEdgePanelStatusTip
							modelName={modelName}
							detail={modelReasoningLabel}
							status={progress}
							showActivityIndicator={progressIsActive}
						/>
					}
					toggleTipOpen={!composerOpen || Boolean(progress)}
					endActionsLabel="Diagram generation controls"
					toggleTipClassName="bg-base-200 border-base-300 pointer-events-none select-none max-w-[min(30rem,calc(100vw-2rem))] overflow-hidden rounded-full border px-2 py-1 shadow-xs"

					endActions={runtimeControls}
					onOpenChange={next => {
						if (next) {
							openComposer();
						} else {
							setComposerOverride(false);
						}
					}}
				>
					<DiagramComposer
						ref={composer}
						document={document}
						state={state}
						active={active}
						visible={composerOpen}
						onSubmissionStarted={() => {
							setComposerOverride(false);
						}}
						onSubmissionFailed={() => {
							setComposerOverride(true);
						}}
						onDraftChange={setAttachmentDraft}
						preferences={preferences}
					/>
				</EdgePanel>
			</div>
			<EdgePanel
				edge="right"
				mode={narrow ? 'overlay' : 'docked'}
				chromeMode="overlay"
				label="Diagram versions"
				openLabel="Open version timeline"
				closeLabel="Collapse version timeline"
				open={rightOpen}
				sideWidth={sidePanelWidth}
				sideHeight="calc(100% - 1rem)"
				bodyClassName="p-1"
				onOpenChange={next => {
					setRightOpen(next);
					if (next && narrow) {
						setLeftOpen(false);
						setComposerOverride(false);
					}
				}}
			>
				<DiagramTimeline
					document={document}
					state={state}
					onSelected={() => {
						if (narrow) {
							setRightOpen(false);
						}
					}}
				/>
			</EdgePanel>

			<ModalConfirmDialog
				isOpen={active && stopOpen}
				title="Stop diagram generation?"
				message="Previously completed versions will be kept."
				confirmLabel="Stop"
				confirmTone="error"
				onClose={() => {
					setStopOpen(false);
				}}
				onConfirm={stop}
			/>

			<ModalConfirmDialog
				isOpen={active && Boolean(invalidEdit)}
				title="Edit the generated source?"
				message="Load the failed AI output into the code editor? This replaces your unsaved working source."
				confirmLabel="Load source"
				confirmTone="warning"
				onClose={() => {
					setInvalidEdit(undefined);
				}}
				onConfirm={() => {
					if (invalidEdit) {
						applyInvalid(invalidEdit);
					}
				}}
			/>
		</div>
	);
});
