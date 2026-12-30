import { workflowSessionAppAPI as api } from '@/appsdk/app/spec/appapi';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { AttachmentHandle } from '@/appsdk/contexts/spec/attachment';

import type { SaveNextTurnInputCommand, SessionConfiguration, UserInput } from '@/appsdk/sessions/spec/base';
import type {
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSubmissionCommand,
} from '@/appsdk/sessions/spec/workflow';
import { UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import { WorkflowEntryPresentationMode, WorkflowExecutionOutcomeKind } from '@/appsdk/sessions/spec/workflow';
import { WorkflowOptionAvailability } from '@/appsdk/sessions/spec/workflow_base';
import type { RetainedSessionCommand, SessionCommandIdentity } from '@/appsdk/sessions/lib/confirmed_session_command';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { withComposerCommand } from '@/appsdk/sessions/lib/composer_command_lock';
import {
	checkSessionCommandDelivery,
	executeConfirmedSessionCommand,
	isDefinitiveCommandRejection,
	retainSessionCommand,
} from '@/appsdk/sessions/lib/confirmed_session_command';
import { waitForRuntimeValue } from '@/appsdk/sessions/lib/runtime_commands';
import { foregroundOwnsInput } from '@/appsdk/sessions/lib/runtime_presentation';
import { SessionRuntimeConnection } from '@/appsdk/sessions/lib/session_runtime_connection';
import {
	SessionDeliveryUnconfirmed,
	workflowSessionCommandMeta,
} from '@/appsdk/sessions/lib/workflow_session_commands';
import { workflowDataForSubmission } from '@/appsdk/sessions/components/workflowcomposer/workflow_input';

import type { VersionValidationCache } from '@/diagrams/lib/version_projection';
import type { DiagramSubmission } from '@/diagrams/session/submission';
import type { DiagramFormat, DiagramHistory, DiagramSource, DiagramVersion, SelectionContext } from '@/diagrams/spec';
import { assertDiagramSize } from '@/diagrams/lib/formats';
import { frameDiagramSnapshot, readPendingDiagramInput } from '@/diagrams/lib/protocol';
import { projectDiagramHistory } from '@/diagrams/lib/version_projection';
import { DIAGRAM_SESSION_OWNER, emptyDiagram, NEW_DIAGRAM_TITLE, sameDiagram } from '@/diagrams/spec';

type DiagramSessionPhase = 'draft' | 'loading' | 'ready' | 'unavailable' | 'deleted';

export interface DiagramSessionSnapshot {
	sessionID: string;
	persisted: boolean;
	phase: DiagramSessionPhase;
	title: string;

	working: DiagramSource;
	baseline: DiagramSource;
	history: DiagramHistory;
	historicalID?: string;
	selection?: SelectionContext;

	prompt: string;
	targetFormat?: DiagramFormat;

	handles: AttachmentHandle[];
	removedHandles: AttachmentHandle[];

	busy: boolean;
	validating: boolean;
	modelBusy: boolean;
	awaitingExecutionID?: string;

	recovery?: SessionCommandIdentity;
	canRetryOriginal: boolean;

	error?: string;
	notice?: string;

	configuration?: SessionConfiguration;
	store?: SessionRuntimeStore;

	changeVersion: number;
}

interface DiagramSessionOptions {
	sessionID?: string;
	persisted?: boolean;
	recoveryCommandID?: string;
}

interface SuspendedCommand {
	attempt: RetainedSessionCommand;
	resolve: (receipt: WorkflowSessionCommandReceipt) => void;
	reject: (error: unknown) => void;
}

const EMPTY_HISTORY: DiagramHistory = { versions: [] };

function cleanTitle(value: string): string {
	return value
		.replaceAll(/[\u0000-\u001F\u007F]/g, ' ')
		.trim()
		.slice(0, 64);
}

export function displayedDiagram(state: DiagramSessionSnapshot): DiagramSource {
	return state.history.versions.find(version => version.id === state.historicalID) ?? state.working;
}

export function diagramSourceDirty(state: DiagramSessionSnapshot): boolean {
	return !sameDiagram(state.working, state.baseline);
}

export function diagramHasManualChanges(state: DiagramSessionSnapshot): boolean {
	const latest = state.history.versions.at(-1);

	return latest ? !sameDiagram(latest, state.working) : Boolean(state.working.source);
}

export function diagramSessionLocked(state: DiagramSessionSnapshot): boolean {
	return (
		state.busy ||
		state.validating ||
		state.modelBusy ||
		Boolean(state.recovery) ||
		Boolean(state.awaitingExecutionID) ||
		(state.phase !== 'draft' && state.phase !== 'ready')
	);
}

export class DiagramSession {
	private snapshot: DiagramSessionSnapshot;

	private readonly listeners = new Set<() => void>();
	private readonly validationCache: VersionValidationCache = new Map();

	private connection: SessionRuntimeConnection | undefined;
	private validation: AbortController | undefined;
	private loading: Promise<void> | undefined;

	private suspended: SuspendedCommand | undefined;
	private checkingDelivery = false;

	private disposed = false;
	private initialized = false;
	private creating = false;
	private savingPending = false;

	private lastMessages: unknown;
	private knownPendingID: string | undefined;

	private readonly creationID = getUUIDv7();

	public constructor(options: DiagramSessionOptions = {}) {
		const sessionID = options.sessionID ?? getUUIDv7();
		const working = emptyDiagram();

		this.snapshot = {
			sessionID,
			persisted: options.persisted === true,
			phase: options.persisted ? 'loading' : 'draft',
			title: NEW_DIAGRAM_TITLE,

			working,
			baseline: working,
			history: EMPTY_HISTORY,

			prompt: '',
			handles: [],
			removedHandles: [],

			busy: false,
			modelBusy: false,
			validating: false,

			...(options.recoveryCommandID
				? {
						recovery: {
							sessionID,
							commandID: options.recoveryCommandID,
						},
					}
				: {}),

			canRetryOriginal: false,
			changeVersion: 0,
		};
	}

	public readonly getSnapshot = (): DiagramSessionSnapshot => this.snapshot;

	public readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);

		return () => {
			this.listeners.delete(listener);
		};
	};

	private update(patch: Partial<DiagramSessionSnapshot>): void {
		if (this.disposed) {
			return;
		}

		this.snapshot = {
			...this.snapshot,
			...patch,
		};

		for (const listener of this.listeners) {
			listener();
		}
	}

	private changed(): void {
		this.update({ changeVersion: this.snapshot.changeVersion + 1 });
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}

		this.disposed = true;

		this.validation?.abort();
		this.connection?.dispose();

		this.suspended?.reject(new Error('The diagram workspace was closed.'));

		this.suspended = undefined;
		this.validationCache.clear();
		this.listeners.clear();
	}

	private requireLive(): void {
		if (this.disposed) {
			throw new Error('The diagram workspace was closed.');
		}
	}

	private attach(): SessionRuntimeConnection {
		this.requireLive();

		if (this.connection) {
			return this.connection;
		}

		const connection = new SessionRuntimeConnection(
			this.snapshot.sessionID,
			store => {
				if (this.disposed || this.connection?.store !== store) {
					return;
				}

				this.runtimeChanged(store);
			},
			cause => {
				this.failConnection(getErrorMessage(cause, 'The diagram Session could not be synchronized.'));
			}
		);

		this.connection = connection;

		return connection;
	}

	private failConnection(message: string): void {
		this.validation?.abort();

		this.update({
			phase: 'unavailable',
			error: message,
			validating: false,
			modelBusy: false,
		});
	}

	private rejectOwner(): void {
		this.validation?.abort();

		const connection = this.connection;

		this.connection = undefined;

		this.update({
			phase: 'unavailable',
			store: undefined,
			title: 'Unavailable diagram',
			history: EMPTY_HISTORY,
			working: emptyDiagram(),
			baseline: emptyDiagram(),
			historicalID: undefined,
			selection: undefined,
			configuration: undefined,
			handles: [],
			removedHandles: [],
			prompt: '',
			recovery: undefined,
			canRetryOriginal: false,
			busy: false,
			validating: false,
			modelBusy: false,
			error: 'This Session belongs to another application.',
		});

		connection?.dispose();
	}

	private runtimeChanged(store: SessionRuntimeStore): void {
		const view = store.getSnapshot();

		if (view.readState === UnifiedSessionReadState.Deleted) {
			this.validation?.abort();

			this.update({
				phase: 'deleted',
				error: 'This diagram Session has been deleted.',
				modelBusy: false,
				validating: false,
				awaitingExecutionID: undefined,
			});
			return;
		}

		if (view.hydrated && view.owner !== DIAGRAM_SESSION_OWNER) {
			this.rejectOwner();
			return;
		}

		if (
			view.closing ||
			view.readState === UnifiedSessionReadState.Closing ||
			view.readState === UnifiedSessionReadState.Unavailable
		) {
			this.failConnection('This diagram Session is unavailable for changes.');
			return;
		}

		if (!view.hydrated || view.needsResync) {
			if (this.initialized) {
				this.update({ phase: 'loading' });
			}
			return;
		}

		if (view.readState !== UnifiedSessionReadState.Available) {
			return;
		}

		const expected = this.snapshot.awaitingExecutionID;

		const executionObserved =
			expected !== undefined && view.executions.some(execution => execution.executionID === expected);

		this.update({
			store,
			phase: this.initialized ? 'ready' : 'loading',
			title: view.title.trim() || this.snapshot.title,
			modelBusy: view.hasLiveWork || foregroundOwnsInput(view),
			...(executionObserved ? { awaitingExecutionID: undefined } : {}),
		});

		if (!this.initialized) {
			return;
		}

		if (!this.savingPending && !this.snapshot.busy) {
			if (view.hasPendingInput && view.pendingInputCommandID !== this.knownPendingID) {
				this.failConnection(
					'The saved working source changed outside this tab. Export local edits and reopen the diagram.'
				);
				return;
			}

			if (!view.hasPendingInput) {
				this.knownPendingID = undefined;
			}
		}

		if (this.lastMessages !== view.conversation.messages) {
			this.lastMessages = view.conversation.messages;
			void this.reconcileVersions(false);
		}
	}

	private requireStore(): SessionRuntimeStore {
		this.requireLive();

		const store = this.connection?.store;
		const view = store?.getSnapshot();

		if (
			!store ||
			!view?.hydrated ||
			view.owner !== DIAGRAM_SESSION_OWNER ||
			view.sessionID !== this.snapshot.sessionID ||
			view.readState !== UnifiedSessionReadState.Available ||
			view.needsResync ||
			view.closing
		) {
			throw new Error('The diagram Session is not ready.');
		}

		return store;
	}

	public load(): Promise<void> {
		if (this.disposed || !this.snapshot.persisted || this.initialized) {
			return Promise.resolve();
		}

		if (this.loading) {
			return this.loading;
		}

		const request = this.hydrateInitial()
			.catch((cause: unknown) => {
				if (!this.disposed) {
					this.failConnection(getErrorMessage(cause, 'The diagram could not be opened.'));
				}
			})
			.finally(() => {
				if (this.loading === request) {
					this.loading = undefined;
				}
			});

		this.loading = request;

		return request;
	}

	private async hydrateInitial(): Promise<void> {
		const connection = this.attach();

		const read = await connection.hydrate();

		this.requireLive();

		if (this.connection !== connection) {
			throw new Error('This Session belongs to another application.');
		}

		if (read.snapshot?.owner !== DIAGRAM_SESSION_OWNER) {
			if (read.snapshot) {
				this.rejectOwner();
			}

			throw new Error(
				read.snapshot
					? 'This Session belongs to another application.'
					: read.message || 'The diagram Session is not available.'
			);
		}

		const store = connection.store;

		if (store.getSnapshot().readState === UnifiedSessionReadState.Initializing) {
			await waitForRuntimeValue(
				store,
				view => (view.readState === UnifiedSessionReadState.Available ? true : undefined),
				'diagram Session initialization'
			);
		}

		this.requireStore();

		const view = store.getSnapshot();

		this.knownPendingID = view.pendingInputCommandID;

		this.update({
			store,
			persisted: true,
			title: view.title.trim() || this.snapshot.title,
			configuration: structuredClone(view.composerConfiguration),
		});

		if (view.hasPendingInput && !view.pendingInput) {
			throw new Error('The saved diagram input is unavailable.');
		}

		if (view.pendingInput) {
			const input = view.pendingInput.input;
			const restored = readPendingDiagramInput(input.text ?? '');

			this.update({
				working: restored.document,
				baseline: restored.document,
				prompt: restored.request ?? '',
				targetFormat: restored.targetFormat,
				handles: structuredClone(input.attachments ?? []),
			});
		}

		this.initialized = true;
		this.lastMessages = view.conversation.messages;

		await this.reconcileVersions(true);

		this.requireStore();

		this.update({
			phase: 'ready',
			error: undefined,
		});

		this.runtimeChanged(store);

		if (this.snapshot.recovery && !this.suspended) {
			await this.checkDelivery(false);
		}
	}

	private async reconcileVersions(initial: boolean): Promise<void> {
		const store = this.connection?.store;

		if (!store || this.disposed || !this.initialized) {
			return;
		}

		this.validation?.abort();

		const controller = new AbortController();
		this.validation = controller;

		this.update({ validating: true });

		try {
			const history = await projectDiagramHistory(store, this.validationCache, controller.signal);

			if (
				controller.signal.aborted ||
				this.disposed ||
				this.connection?.store !== store ||
				store.getSnapshot().owner !== DIAGRAM_SESSION_OWNER
			) {
				return;
			}

			const previous = this.snapshot.history.versions.at(-1);
			const latest = history.versions.at(-1);

			const changedVersion = latest?.id !== previous?.id;

			const shouldAdopt =
				Boolean(latest) &&
				!history.invalid &&
				!history.protocolError &&
				((initial && !store.getSnapshot().hasPendingInput && !this.creating) ||
					(!initial && changedVersion && !diagramSourceDirty(this.snapshot)));

			const historicalStillExists = history.versions.some(version => version.id === this.snapshot.historicalID);

			this.update({
				history,
				validating: false,
				...(!historicalStillExists ? { historicalID: undefined } : {}),
				...(shouldAdopt && latest
					? {
							working: {
								format: latest.format,
								source: latest.source,
							},
							baseline: {
								format: latest.format,
								source: latest.source,
							},
							selection: undefined,
							targetFormat: undefined,
							historicalID: undefined,
							notice: undefined,
						}
					: {}),
				...(changedVersion && !shouldAdopt && latest && !initial
					? {
							notice: 'A new AI version is available. Your local source was preserved.',
						}
					: {}),
			});

			if (changedVersion || history.invalid || history.protocolError) {
				this.changed();
			}
		} catch (cause) {
			if (!controller.signal.aborted && !this.disposed) {
				this.update({
					validating: false,
					error: getErrorMessage(cause, 'Diagram history could not be reconstructed.'),
				});
			}
		}
	}

	private async issue(attempt: RetainedSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		this.requireLive();

		try {
			return await executeConfirmedSessionCommand(attempt);
		} catch (cause) {
			if (isDefinitiveCommandRejection(cause)) {
				throw cause;
			}

			if (!(cause instanceof SessionDeliveryUnconfirmed)) {
				throw cause;
			}

			this.requireLive();

			return new Promise<WorkflowSessionCommandReceipt>((resolve, reject) => {
				this.suspended = {
					attempt,
					resolve,
					reject,
				};

				this.update({
					recovery: {
						sessionID: attempt.sessionID,
						commandID: attempt.commandID,
					},
					canRetryOriginal: true,
					error: cause.message,
				});
			});
		}
	}

	public async checkDelivery(replay: boolean): Promise<void> {
		const recovery = this.snapshot.recovery;

		if (!recovery || this.checkingDelivery || this.disposed) {
			return;
		}

		this.checkingDelivery = true;

		const suspended = this.suspended;

		try {
			let receipt = await checkSessionCommandDelivery(recovery, suspended?.attempt.label ?? 'Diagram command');

			this.requireLive();

			if (!receipt && replay && suspended) {
				receipt = await executeConfirmedSessionCommand(suspended.attempt);
			}

			if (!receipt) {
				this.update({
					error: 'The previous command has no confirmed outcome.',
				});
				return;
			}

			this.suspended = undefined;

			this.update({
				recovery: undefined,
				canRetryOriginal: false,
				error: undefined,
				...(!suspended && receipt.executionID
					? {
							awaitingExecutionID: this.connection?.store.getExecution(receipt.executionID)
								? undefined
								: receipt.executionID,
						}
					: {}),
			});

			suspended?.resolve(receipt);
		} catch (cause) {
			if (isDefinitiveCommandRejection(cause)) {
				this.suspended = undefined;

				this.update({
					recovery: undefined,
					canRetryOriginal: false,
					error: getErrorMessage(cause, 'The command was rejected.'),
				});

				suspended?.reject(cause);
			} else {
				this.update({
					error: getErrorMessage(cause, 'Delivery could not be confirmed.'),
				});
			}
		} finally {
			this.checkingDelivery = false;
		}
	}

	private async ensureCreated(): Promise<SessionRuntimeStore> {
		if (this.snapshot.persisted) {
			return this.requireStore();
		}

		const connection = this.attach();
		const sessionID = this.snapshot.sessionID;

		const command: WorkflowSessionCreateCommand = {
			meta: workflowSessionCommandMeta({ id: this.creationID }),
			sessionID,
			owner: DIAGRAM_SESSION_OWNER,
			title: this.snapshot.title,
			defaults: {
				history: { includePreviousUserTurns: 3 },
			},
		};

		this.creating = true;

		try {
			await this.issue(retainSessionCommand(sessionID, 'Create diagram', command, value => api.createSession(value)));

			this.requireLive();

			this.update({
				persisted: true,
				phase: 'loading',
			});

			this.changed();

			await this.hydrateInitial();

			return this.requireStore();
		} catch (cause) {
			if (!this.snapshot.persisted && this.connection === connection) {
				connection.dispose();
				this.connection = undefined;
			}

			throw cause;
		} finally {
			this.creating = false;
		}
	}

	private async mutation(action: () => Promise<void>): Promise<boolean> {
		if (diagramSessionLocked(this.snapshot)) {
			return false;
		}

		this.update({
			busy: true,
			error: undefined,
			notice: undefined,
		});

		try {
			await action();
			this.requireLive();
			return true;
		} catch (cause) {
			if (!this.disposed) {
				this.update({
					error: getErrorMessage(cause, 'The diagram action could not be completed.'),
					...(this.snapshot.persisted && !this.initialized ? { phase: 'unavailable' as const } : {}),
				});
			}

			return false;
		} finally {
			this.update({ busy: false });

			if (this.initialized && this.connection) {
				this.runtimeChanged(this.connection.store);
			}
		}
	}

	private async savePending(store: SessionRuntimeStore, input: UserInput): Promise<void> {
		const sessionID = store.sessionID;
		const revision = store.getCommandState().sessionRevision;

		const command: SaveNextTurnInputCommand = {
			meta: {
				id: getUUIDv7(),
				expectedSessionRevision: revision,
			},
			sessionID,
			input,
		};

		this.savingPending = true;

		try {
			const receipt = await this.issue(
				retainSessionCommand(sessionID, 'Save diagram input', command, value => api.saveNextTurnInput(value))
			);

			this.requireStore();

			await waitForRuntimeValue(
				store,
				view => {
					if (view.owner !== DIAGRAM_SESSION_OWNER) {
						throw new Error('The diagram Session owner changed.');
					}

					if (
						view.pendingInputCommandID === command.meta.id &&
						view.hasPendingInput &&
						view.sessionRevision >= (receipt.baseRevision ?? receipt.sessionRevision ?? 0)
					) {
						return true;
					}

					return undefined;
				},
				'the saved working source'
			);

			this.knownPendingID = command.meta.id;
		} finally {
			this.savingPending = false;
		}
	}

	public setSource(source: string): void {
		if (diagramSessionLocked(this.snapshot) || this.snapshot.historicalID) {
			return;
		}

		this.update({
			working: {
				...this.snapshot.working,
				source,
			},
			selection: undefined,
			error: undefined,
			notice: undefined,
		});
	}

	public replaceWorking(document: DiagramSource): void {
		if (diagramSessionLocked(this.snapshot)) {
			return;
		}

		assertDiagramSize(document.source);

		this.update({
			working: { ...document },
			historicalID: undefined,
			selection: undefined,
			targetFormat: undefined,
			notice: undefined,
			error: undefined,
		});
	}

	public setPrompt(prompt: string): void {
		if (!this.snapshot.busy && !this.snapshot.recovery) {
			this.update({ prompt });
		}
	}

	public setTargetFormat(format: DiagramFormat): void {
		if (diagramSessionLocked(this.snapshot) || this.snapshot.historicalID) {
			return;
		}

		if (!this.snapshot.working.source.trim()) {
			this.update({
				working: emptyDiagram(format),
				...(this.snapshot.baseline.source === '' ? { baseline: emptyDiagram(format) } : {}),
				targetFormat: undefined,
				selection: undefined,
			});
			return;
		}

		this.update({
			targetFormat: format === this.snapshot.working.format ? undefined : format,
			selection: undefined,
		});
	}

	public selectTarget(selection: SelectionContext | null): void {
		this.update({ selection: selection ?? undefined });
	}

	public viewVersion(id?: string): void {
		if (id !== undefined && !this.snapshot.history.versions.some(version => version.id === id)) {
			return;
		}

		this.update({
			historicalID: id,
			selection: undefined,
		});
	}

	public restoreVersion(version: DiagramVersion): void {
		const existing = this.snapshot.history.versions.find(item => item.id === version.id);

		if (existing) {
			this.replaceWorking({
				format: existing.format,
				source: existing.source,
			});
		}
	}

	public removeHandle(handle: AttachmentHandle): void {
		if (this.snapshot.busy) {
			return;
		}

		this.update({
			handles: this.snapshot.handles.filter(item => item !== handle),
			removedHandles: [...this.snapshot.removedHandles, handle],
		});
	}

	public restoreHandles(handles: AttachmentHandle[]): void {
		const selected = new Set(handles);

		this.update({
			handles: [...this.snapshot.handles, ...this.snapshot.removedHandles.filter(item => selected.has(item))],
			removedHandles: this.snapshot.removedHandles.filter(item => !selected.has(item)),
		});
	}

	public clearHandles(): void {
		this.update({ handles: [], removedHandles: [] });
	}

	public dismissError(): void {
		if (!this.snapshot.recovery) {
			this.update({ error: undefined, notice: undefined });
		}
	}

	public reportError(cause: unknown): void {
		this.update({
			error: getErrorMessage(cause, 'The diagram action failed.'),
		});
	}

	public async rename(raw: string): Promise<boolean> {
		const title = cleanTitle(raw);

		if (!title || title === this.snapshot.title) {
			return false;
		}

		if (!this.snapshot.persisted && !this.snapshot.busy) {
			this.update({ title });
			return true;
		}

		return this.mutation(async () => {
			const store = this.requireStore();

			await withComposerCommand(store, async () => {
				const command = {
					meta: {
						id: getUUIDv7(),
						expectedSessionRevision: store.getCommandState().sessionRevision,
					},
					sessionID: store.sessionID,
					title,
				};

				await this.issue(
					retainSessionCommand(store.sessionID, 'Rename diagram', command, value => api.renameSession(value))
				);

				await waitForRuntimeValue(store, view => (view.title === title ? true : undefined), 'the renamed diagram');

				this.update({ title });
				this.changed();
			});
		});
	}

	public async save(): Promise<boolean> {
		if (this.snapshot.historicalID) {
			return false;
		}

		const working = { ...this.snapshot.working };

		return this.mutation(async () => {
			const text = frameDiagramSnapshot(working);
			const store = await this.ensureCreated();

			await withComposerCommand(store, async () => {
				this.requireStore();

				if (foregroundOwnsInput(store.getSnapshot())) {
					throw new Error('Finish the current response before saving.');
				}

				await this.savePending(store, {
					text,
					...(this.snapshot.handles.length > 0 ? { attachments: structuredClone(this.snapshot.handles) } : {}),
				});

				this.update({
					baseline: working,
					notice: 'Working source saved.',
				});

				this.changed();
			});
		});
	}

	public async submit(submission: DiagramSubmission, titleHint?: string): Promise<boolean> {
		if (this.snapshot.historicalID) {
			return false;
		}

		return this.mutation(async () => {
			if (!this.snapshot.persisted && this.snapshot.title === NEW_DIAGRAM_TITLE) {
				const nextTitle = cleanTitle(titleHint?.split('\n')[0] ?? '');

				if (nextTitle) {
					this.update({ title: nextTitle });
				}
			}

			const store = await this.ensureCreated();

			await withComposerCommand(store, async () => {
				const view = this.requireStore().getSnapshot();

				if (foregroundOwnsInput(view)) {
					throw new Error('Finish the current response first.');
				}

				const description = await api.getWorkflowEntryDescription({
					sessionID: store.sessionID,
				});

				this.requireStore();

				const ordinary = description.presentation.messageWorkflow;

				if (ordinary.availability !== WorkflowOptionAvailability.Available) {
					throw new Error('The ordinary message workflow is unavailable.');
				}

				const selection = {
					workflow: structuredClone(ordinary.workflow),
				};

				const entry =
					description.presentation.mode ===
						WorkflowEntryPresentationMode.WorkflowEntryPresentationModeOrdinaryMessage &&
					description.workflow.workflow.rootID === ordinary.workflow.rootID &&
					description.workflow.workflow.artifactID === ordinary.workflow.artifactID
						? description
						: await api.getWorkflowEntryDescription({
								sessionID: store.sessionID,
								selection,
							});

				this.requireStore();

				if (entry.presentation.mode !== WorkflowEntryPresentationMode.WorkflowEntryPresentationModeOrdinaryMessage) {
					throw new Error('Diagrammer requires an ordinary message workflow.');
				}

				if (foregroundOwnsInput(store.getSnapshot())) {
					throw new Error('A response started before this request was submitted.');
				}

				const usePendingInput = store.getSnapshot().hasPendingInput;

				if (usePendingInput) {
					await this.savePending(store, submission.message);
				}

				const current = this.requireStore().getSnapshot();

				if (
					foregroundOwnsInput(current) ||
					(usePendingInput && current.pendingInputCommandID !== this.knownPendingID)
				) {
					throw new Error('The pending diagram request changed.');
				}

				const data = workflowDataForSubmission(entry.input, entry.input?.defaultValue, submission.message.text);

				const executionID = getUUIDv7();

				const command: WorkflowSubmissionCommand = {
					meta: workflowSessionCommandMeta({
						expectedBaseRevision: current.sessionRevision,
						expectedWorkflowRevision: current.workflowRevision,
						expectedBindingGeneration: current.selection?.generation,
					}),
					sessionID: store.sessionID,
					executionID,
					workflowSelection: selection,
					configuration: structuredClone(submission.configuration),
					limits: {
						turn: {
							maxModelOperations: 1,
						},
					},
					input: {
						usePendingInput,
						...(usePendingInput ? {} : { message: submission.message }),
						...(data === undefined ? {} : { data }),
					},
				};

				const submittedSource = { ...this.snapshot.working };

				const receipt = await this.issue(
					retainSessionCommand(store.sessionID, 'Send diagram request', command, value => api.submit(value))
				);

				this.requireLive();

				const expected = receipt.executionID ?? executionID;
				const execution = store.getExecution(expected);

				this.update({
					prompt: '',
					handles: [],
					removedHandles: [],
					selection: undefined,
					baseline: submittedSource,
					awaitingExecutionID: execution ? undefined : expected,
					configuration: structuredClone(submission.configuration),
				});

				this.changed();

				if (!execution) {
					try {
						await waitForRuntimeValue(
							store,
							currentView => (currentView.executions.some(item => item.executionID === expected) ? true : undefined),
							'the admitted diagram request'
						);

						this.update({ awaitingExecutionID: undefined });
					} catch {
						this.update({
							notice: 'The request was accepted. Waiting for Session event delivery.',
						});
					}
				}

				const latest = store.getExecution(expected);

				if (latest?.outcome?.kind === WorkflowExecutionOutcomeKind.Failed) {
					this.update({
						error: latest.outcome.error?.message || 'The diagram request failed.',
					});
				}

				this.lastMessages = undefined;
			});
		});
	}

	public async retryConnection(): Promise<void> {
		if (this.disposed || this.snapshot.busy) {
			return;
		}

		const connection = this.connection;

		if (!connection || !this.initialized) {
			if (connection) {
				connection.dispose();
				this.connection = undefined;
			}

			this.update({ phase: 'loading', error: undefined });
			await this.load();
			return;
		}

		this.update({ phase: 'loading', error: undefined });

		try {
			await connection.hydrate(true);

			const view = this.requireStore().getSnapshot();

			if (view.hasPendingInput && view.pendingInputCommandID !== this.knownPendingID) {
				throw new Error('The saved source changed outside this tab. Export local edits and reopen the diagram.');
			}

			this.update({ phase: 'ready' });
			this.runtimeChanged(connection.store);
		} catch (cause) {
			this.failConnection(getErrorMessage(cause, 'The diagram Session could not be recovered.'));
		}
	}
}
