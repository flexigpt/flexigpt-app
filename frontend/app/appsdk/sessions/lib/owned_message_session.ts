// oxlint-disable max-classes-per-file
import { workflowSessionAppAPI as api } from '@/appsdk/app/spec/appapi';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { SaveNextTurnInputCommand, SessionConfiguration, UserInput } from '@/appsdk/sessions/spec/base';
import type {
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSubmissionCommand,
} from '@/appsdk/sessions/spec/workflow';
import { UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import type { RetainedSessionCommand, SessionCommandIdentity } from '@/appsdk/sessions/lib/confirmed_session_command';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { withComposerCommand } from '@/appsdk/sessions/lib/composer_command_lock';
import {
	checkSessionCommandDelivery,
	executeConfirmedSessionCommand,
	isDefinitiveCommandRejection,
	retainSessionCommand,
} from '@/appsdk/sessions/lib/confirmed_session_command';
import { resolveOrdinaryMessageEntry } from '@/appsdk/sessions/lib/ordinary_message';
import { waitForRuntimeValue } from '@/appsdk/sessions/lib/runtime_commands';
import { foregroundOwnsInput } from '@/appsdk/sessions/lib/runtime_presentation';
import { SessionRuntimeConnection } from '@/appsdk/sessions/lib/session_runtime_connection';
import { workflowSessionCommandMeta } from '@/appsdk/sessions/lib/workflow_session_commands';

type OwnedSessionPhase = 'draft' | 'loading' | 'ready' | 'unavailable' | 'deleted';

export interface OwnedSessionState {
	sessionID: string;
	title: string;
	persisted: boolean;
	phase: OwnedSessionPhase;
	store?: SessionRuntimeStore;
	configuration?: SessionConfiguration;
	busy: boolean;
	modelBusy: boolean;
	awaitingExecutionID?: string;
	recovery?: SessionCommandIdentity;
	canRetryOriginal: boolean;
	error?: string;
	ownerRejected?: boolean;
	changeVersion: number;
}

export interface OwnedSessionOptions {
	owner: string;
	newTitle: string;
	sessionID?: string;
	persisted?: boolean;
	recoveryCommandID?: string;
	defaultHistory?: number;
}

export interface PendingInputOwnership {
	/**
	 * An undefined ID explicitly expects no saved input.
	 */
	commandID?: string;
}

export interface PendingInputSaveResult {
	commandID: string;
	sessionRevision: number;
}

export class PendingInputConflict extends Error {}

interface SuspendedCommand {
	attempt: RetainedSessionCommand;
	resolve: (receipt: WorkflowSessionCommandReceipt) => void;
	reject: (error: unknown) => void;
}

function cleanDocumentTitle(raw: string): string {
	return raw
		.replaceAll(/[\u0000-\u001F\u007F]/gu, ' ')
		.trim()
		.slice(0, 64);
}

export class OwnedMessageSession {
	private state: OwnedSessionState;
	private readonly listeners = new Set<() => void>();
	private connection?: SessionRuntimeConnection;
	private loading?: Promise<void>;
	private suspended?: SuspendedCommand;
	private checking = false;
	private initialized = false;
	private disposed = false;

	public constructor(private readonly options: OwnedSessionOptions) {
		if (!options.owner.trim()) {
			throw new Error('A document Session requires an explicit owner.');
		}

		const sessionID = options.sessionID ?? getUUIDv7();

		this.state = {
			sessionID,
			title: options.newTitle,
			persisted: options.persisted === true,
			phase: options.persisted ? 'loading' : 'draft',
			busy: false,
			modelBusy: false,
			canRetryOriginal: false,
			changeVersion: 0,
			...(options.recoveryCommandID
				? {
						recovery: {
							sessionID,
							commandID: options.recoveryCommandID,
						},
					}
				: {}),
		};
	}

	public readonly getSnapshot = (): OwnedSessionState => this.state;

	public readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);

		return () => {
			this.listeners.delete(listener);
		};
	};

	private update(patch: Partial<OwnedSessionState>): void {
		if (this.disposed) {
			return;
		}

		this.state = { ...this.state, ...patch };

		for (const listener of this.listeners) {
			listener();
		}
	}

	private live(): void {
		if (this.disposed) {
			throw new Error('The document Session was closed.');
		}
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}

		this.disposed = true;

		this.connection?.dispose();
		this.suspended?.reject(new Error('The document Session was closed.'));

		this.suspended = undefined;
		this.listeners.clear();
	}

	public reportError(cause: unknown): void {
		this.update({
			error: getErrorMessage(cause, 'The Session action could not be completed.'),
		});
	}

	public dismissError(): void {
		if (!this.state.recovery) {
			this.update({ error: undefined });
		}
	}

	private attach(): SessionRuntimeConnection {
		this.live();

		if (this.connection) {
			return this.connection;
		}

		this.connection = new SessionRuntimeConnection(
			this.state.sessionID,
			store => {
				if (this.disposed || this.connection?.store !== store) {
					return;
				}

				const view = store.getSnapshot();

				if (view.readState === UnifiedSessionReadState.Deleted) {
					this.update({
						phase: 'deleted',
						store: undefined,
						modelBusy: false,
						error: 'This Session has been deleted.',
					});
					return;
				}

				if (view.hydrated && view.owner !== this.options.owner) {
					const rejected = this.connection;

					this.connection = undefined;

					this.update({
						phase: 'unavailable',
						store: undefined,
						configuration: undefined,
						title: 'Unavailable document',
						ownerRejected: true,
						modelBusy: false,
						error: 'This Session belongs to another application.',
					});

					rejected?.dispose();
					return;
				}

				if (view.closing || view.readState === UnifiedSessionReadState.Unavailable) {
					this.update({
						phase: 'unavailable',
						modelBusy: false,
						error: 'This Session is unavailable for changes.',
					});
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

				const awaiting = this.state.awaitingExecutionID;
				const observed = awaiting && store.getExecution(awaiting);

				this.update({
					store,
					title: view.title || this.state.title,
					phase: this.initialized ? 'ready' : 'loading',
					modelBusy: view.hasLiveWork || foregroundOwnsInput(view),
					...(observed ? { awaitingExecutionID: undefined } : {}),
				});
			},
			cause => {
				this.update({
					phase: 'unavailable',
					error: getErrorMessage(cause, 'The Session could not be synchronized.'),
				});
			}
		);

		return this.connection;
	}

	public requireStore(): SessionRuntimeStore {
		this.live();

		const store = this.connection?.store;
		const view = store?.getSnapshot();

		if (
			!store ||
			!view?.hydrated ||
			view.sessionID !== this.state.sessionID ||
			view.owner !== this.options.owner ||
			view.needsResync ||
			view.closing ||
			view.readState !== UnifiedSessionReadState.Available
		) {
			throw new Error('The Session is not available.');
		}

		return store;
	}

	private async hydrate(force = false): Promise<void> {
		const connection = this.attach();
		const read = await connection.hydrate(force);

		this.live();

		if (connection !== this.connection) {
			throw new Error('The Session connection changed.');
		}

		if (!read.snapshot || read.snapshot.owner !== this.options.owner) {
			throw new Error(read.message || 'The Session is not available to this application.');
		}

		if (connection.store.getSnapshot().readState === UnifiedSessionReadState.Initializing) {
			await waitForRuntimeValue(
				connection.store,
				view => (view.readState === UnifiedSessionReadState.Available ? true : undefined),
				'Session initialization'
			);
		}

		const store = this.requireStore();
		const view = store.getSnapshot();

		this.initialized = true;

		this.update({
			store,
			phase: 'ready',
			persisted: true,
			ownerRejected: false,
			title: view.title || this.state.title,
			configuration: structuredClone(view.composerConfiguration),
			modelBusy: view.hasLiveWork || foregroundOwnsInput(view),
			error: undefined,
		});
	}

	public load(): Promise<void> {
		if (this.disposed || this.loading) {
			return this.loading ?? Promise.resolve();
		}

		if (this.initialized && this.state.phase === 'ready') {
			return Promise.resolve();
		}

		const request = (async () => {
			try {
				if (this.state.recovery && !this.suspended) {
					await this.checkDelivery(false);

					if (this.state.recovery && !this.state.persisted) {
						return;
					}
				}

				if (this.state.persisted && !this.initialized) {
					await this.hydrate();
				}
			} catch (cause) {
				if (!this.disposed && this.state.phase !== 'deleted') {
					this.update({
						phase: 'unavailable',
						error: getErrorMessage(cause, 'The Session could not be opened.'),
					});
				}
			}
		})().finally(() => {
			if (this.loading === request) {
				this.loading = undefined;
			}
		});

		this.loading = request;
		return request;
	}

	public async retryConnection(): Promise<void> {
		if (this.disposed || !this.state.persisted || this.state.busy) {
			return;
		}

		this.update({ phase: 'loading', error: undefined });

		try {
			await this.hydrate(true);
		} catch (cause) {
			this.update({
				phase: 'unavailable',
				error: getErrorMessage(cause, 'Session recovery failed.'),
			});
		}
	}

	private async issue(attempt: RetainedSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		this.live();

		this.update({
			recovery: {
				sessionID: attempt.sessionID,
				commandID: attempt.commandID,
			},
			canRetryOriginal: false,
		});

		try {
			const receipt = await executeConfirmedSessionCommand(attempt);

			this.update({
				recovery: undefined,
				canRetryOriginal: false,
			});

			return receipt;
		} catch (cause) {
			if (isDefinitiveCommandRejection(cause)) {
				this.update({
					recovery: undefined,
					canRetryOriginal: false,
				});

				throw cause;
			}

			this.live();

			return new Promise<WorkflowSessionCommandReceipt>((resolve, reject) => {
				this.suspended = { attempt, resolve, reject };

				this.update({
					canRetryOriginal: true,
					error: 'Delivery could not be confirmed. Check delivery before retrying.',
				});
			});
		}
	}

	public async checkDelivery(replay: boolean): Promise<void> {
		const recovery = this.state.recovery;

		if (!recovery || this.checking || this.disposed) {
			return;
		}

		this.checking = true;
		const suspended = this.suspended;

		try {
			let receipt = await checkSessionCommandDelivery(recovery, suspended?.attempt.label ?? 'Document command');

			this.live();

			if (!receipt && replay && suspended) {
				receipt = await executeConfirmedSessionCommand(suspended.attempt);
			}

			if (!receipt) {
				this.update({ error: 'The previous command has no confirmed outcome.' });
				return;
			}

			this.suspended = undefined;

			this.update({
				recovery: undefined,
				canRetryOriginal: false,
				persisted: true,
				error: undefined,
				...(receipt.executionID && !this.connection?.store.getExecution(receipt.executionID)
					? { awaitingExecutionID: receipt.executionID }
					: {}),
			});

			if (suspended) {
				suspended.resolve(receipt);
			} else if (!this.initialized) {
				await this.hydrate();
			}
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
				this.reportError(cause);
			}
		} finally {
			this.checking = false;
		}
	}

	private async ensureCreated(): Promise<SessionRuntimeStore> {
		if (this.state.persisted) {
			return this.requireStore();
		}

		const connection = this.attach();

		const command: WorkflowSessionCreateCommand = {
			meta: workflowSessionCommandMeta(),
			sessionID: this.state.sessionID,
			title: this.state.title,
			owner: this.options.owner,
			defaults: {
				history: {
					includePreviousUserTurns: this.options.defaultHistory ?? 3,
				},
			},
		};

		try {
			await this.issue(
				retainSessionCommand(this.state.sessionID, 'Create document Session', command, value =>
					api.createSession(value)
				)
			);

			this.live();

			this.update({
				persisted: true,
				phase: 'loading',
				changeVersion: this.state.changeVersion + 1,
			});

			await this.hydrate();

			return this.requireStore();
		} catch (cause) {
			if (!this.state.persisted && this.connection === connection) {
				connection.dispose();
				this.connection = undefined;
			}

			if (this.state.persisted && !this.initialized) {
				this.update({ phase: 'unavailable' });
			}

			throw cause;
		}
	}

	private async mutate<T>(operation: () => Promise<T>): Promise<T> {
		this.live();

		if (
			this.state.busy ||
			this.state.recovery ||
			this.state.awaitingExecutionID ||
			!['draft', 'ready'].includes(this.state.phase)
		) {
			throw new Error('Finish the pending Session action first.');
		}

		this.update({ busy: true, error: undefined });

		try {
			const result = await operation();
			this.live();

			return result;
		} catch (cause) {
			this.reportError(cause);
			throw cause;
		} finally {
			this.update({ busy: false });
		}
	}

	public async create(): Promise<SessionRuntimeStore> {
		if (this.state.persisted && this.initialized) {
			return this.requireStore();
		}

		return this.mutate(() => this.ensureCreated());
	}

	private assertPendingOwnership(store: SessionRuntimeStore, ownership?: PendingInputOwnership): void {
		const view = store.getSnapshot();

		if (!ownership) {
			if (view.hasPendingInput) {
				throw new PendingInputConflict('This Session has a saved next-turn input.');
			}
			return;
		}

		if (view.hasPendingInput !== Boolean(ownership.commandID) || view.pendingInputCommandID !== ownership.commandID) {
			throw new PendingInputConflict('The saved document changed outside this workspace. Local edits were kept.');
		}
	}

	public async savePreparedInput(
		input: UserInput,
		ownership: PendingInputOwnership,
		commandID = getUUIDv7()
	): Promise<PendingInputSaveResult> {
		return this.mutate(async () => {
			const store = await this.ensureCreated();

			return withComposerCommand(store, async () => {
				this.requireStore();
				this.assertPendingOwnership(store, ownership);

				const before = store.getSnapshot();

				if (foregroundOwnsInput(before)) {
					throw new Error('Wait for the current response before saving.');
				}

				const command: SaveNextTurnInputCommand = {
					meta: {
						id: commandID,
						expectedSessionRevision: before.sessionRevision,
					},
					sessionID: store.sessionID,
					input: structuredClone(input),
				};

				const receipt = await this.issue(
					retainSessionCommand(store.sessionID, 'Save prepared input', command, value => api.saveNextTurnInput(value))
				);

				this.requireStore();

				const revision = await waitForRuntimeValue(
					store,
					view => {
						if (view.owner !== this.options.owner) {
							throw new Error('The Session owner changed.');
						}

						if (
							view.hasPendingInput &&
							view.pendingInputCommandID === commandID &&
							view.sessionRevision >= (receipt.baseRevision ?? receipt.sessionRevision ?? 0)
						) {
							return view.sessionRevision;
						}

						return undefined;
					},
					'the saved document'
				);

				this.update({ changeVersion: this.state.changeVersion + 1 });

				return { commandID, sessionRevision: revision };
			});
		});
	}

	public async rename(value: string): Promise<boolean> {
		const title = cleanDocumentTitle(value);

		if (!title || this.state.title === title) {
			return false;
		}

		if (!this.state.persisted && !this.state.busy && !this.state.recovery) {
			this.update({ title });
			return true;
		}

		try {
			return await this.mutate(async () => {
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
						retainSessionCommand(store.sessionID, 'Rename document', command, input => api.renameSession(input))
					);

					await waitForRuntimeValue(store, view => (view.title === title ? true : undefined), 'the renamed document');
				});

				this.update({
					title,
					changeVersion: this.state.changeVersion + 1,
				});

				return true;
			});
		} catch {
			return false;
		}
	}

	public async submit(
		message: UserInput,
		configuration: SessionConfiguration,
		ownership?: PendingInputOwnership
	): Promise<string> {
		return this.mutate(async () => {
			const store = await this.ensureCreated();

			return withComposerCommand(store, async () => {
				const before = this.requireStore().getSnapshot();
				this.assertPendingOwnership(store, ownership);

				if (foregroundOwnsInput(before)) {
					throw new Error('The Session already has foreground work.');
				}

				const { selection, dataForText } = await resolveOrdinaryMessageEntry(store.sessionID);

				const current = this.requireStore().getSnapshot();
				this.assertPendingOwnership(store, ownership);

				if (
					foregroundOwnsInput(current) ||
					current.sessionRevision !== before.sessionRevision ||
					current.workflowRevision !== before.workflowRevision
				) {
					throw new Error('The Session changed while preparing the request. Try again.');
				}

				const data = dataForText(message.text);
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
					configuration: structuredClone(configuration),
					input: {
						message: structuredClone(message),
						usePendingInput: false,
						...(data === undefined ? {} : { data }),
					},
					limits: {
						turn: {
							maxModelOperations: 1,
						},
					},
				};

				const receipt = await this.issue(
					retainSessionCommand(store.sessionID, 'Send document request', command, value => api.submit(value))
				);

				this.live();

				const expected = receipt.executionID ?? executionID;

				this.update({
					awaitingExecutionID: store.getExecution(expected) ? undefined : expected,
					configuration: structuredClone(configuration),
					changeVersion: this.state.changeVersion + 1,
				});

				return expected;
			});
		});
	}
}
