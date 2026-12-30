import type {
	UnifiedSessionSnapshot,
	WorkflowActionDescriptor,
	WorkflowResponseControlKind,
	WorkflowResponseTarget,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';

export interface SessionRuntimeReadInspection {
	sequence: number;
	actions: WorkflowActionDescriptor[];
}

export interface SessionRuntimeCommandInspection {
	kind: WorkflowResponseControlKind;
	target: WorkflowResponseTarget;
	callIDs?: readonly string[];
	waitID?: string;
	follow?: boolean;
	phase: 'request' | 'receipt' | 'failed';
	commandID?: string;
	accepted?: boolean;
	pending?: boolean;
	committed?: boolean;
	admitted?: string[];
	alreadyActive?: string[];
	waits?: string[];
	rejection?: string;
}

const reads = new WeakMap<SessionRuntimeStore, SessionRuntimeReadInspection>();
const commands = new WeakMap<SessionRuntimeStore, SessionRuntimeCommandInspection[]>();

export function noteSessionRuntimeRead(store: SessionRuntimeStore, snapshot: UnifiedSessionSnapshot): void {
	reads.set(store, {
		sequence: snapshot.eventSequence,
		actions: [...snapshot.presentation.actions],
	});
}

export function getSessionRuntimeRead(store: SessionRuntimeStore): SessionRuntimeReadInspection | undefined {
	return reads.get(store);
}

export function noteSessionRuntimeResponseCommand(
	store: SessionRuntimeStore,
	phase: SessionRuntimeCommandInspection['phase'],
	kind: WorkflowResponseControlKind,
	target: WorkflowResponseTarget,
	ids?: readonly string[],
	waitID?: string,
	follow?: boolean,
	receipt?: WorkflowSessionCommandReceipt
): void {
	const next: SessionRuntimeCommandInspection = {
		phase,
		kind,
		target: { ...target },
		...(ids?.length ? { callIDs: [...ids] } : {}),
		...(waitID === undefined ? {} : { waitID }),
		...(follow === undefined ? {} : { follow }),
		...(receipt?.commandID === undefined ? {} : { commandID: receipt.commandID }),
		...(receipt?.accepted === undefined ? {} : { accepted: receipt.accepted }),
		...(receipt?.pending === undefined ? {} : { pending: receipt.pending }),
		...(receipt?.committed === undefined ? {} : { committed: receipt.committed }),
		...(receipt?.toolCallIDs === undefined ? {} : { admitted: [...receipt.toolCallIDs] }),
		...(receipt?.alreadyActiveToolCallIDs === undefined
			? {}
			: { alreadyActive: [...receipt.alreadyActiveToolCallIDs] }),
		...(receipt?.waitIDs === undefined ? {} : { waits: [...receipt.waitIDs] }),
		...(receipt?.rejection?.code === undefined ? {} : { rejection: receipt.rejection.code }),
	};

	commands.set(store, [...(commands.get(store) ?? []).slice(-15), next]);
}

export function getSessionRuntimeResponseCommands(
	store: SessionRuntimeStore
): readonly SessionRuntimeCommandInspection[] {
	return commands.get(store) ?? [];
}
