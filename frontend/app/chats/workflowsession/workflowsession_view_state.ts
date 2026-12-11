import type { SessionID, SessionOpaqueJSON } from '@/spec/session/base_core';
import type { UIWorkflowSessionPreferenceScope } from '@/spec/session/ui_workflow';
import type { WorkflowSubmissionLimits } from '@/spec/session/workflow';
import type { WorkflowDestinationOverride, WorkflowSelectionRequest } from '@/spec/session/workflow_base';

export interface WorkflowSessionComposerViewDraft {
	tabID: string;
	sessionID?: SessionID;
	text: string;
	selection?: WorkflowSelectionRequest;
	data?: SessionOpaqueJSON;
	rawData: string;
	destinationOverrides: WorkflowDestinationOverride[];
	limits?: WorkflowSubmissionLimits;
	preferenceScope: UIWorkflowSessionPreferenceScope;
	updatedAt: string;
}

interface WorkflowSessionViewState {
	version: 1;
	composerDrafts: WorkflowSessionComposerViewDraft[];
}

const STORAGE_KEY = 'app.workflowsession.view-state.v1';

let cachedState: WorkflowSessionViewState | undefined;

function emptyState(): WorkflowSessionViewState {
	return {
		version: 1,
		composerDrafts: [],
	};
}

function storageAvailable(): boolean {
	return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function readState(): WorkflowSessionViewState {
	if (cachedState) {
		return cachedState;
	}

	if (!storageAvailable()) {
		cachedState = emptyState();
		return cachedState;
	}

	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) {
			cachedState = emptyState();
			return cachedState;
		}

		const parsed = JSON.parse(raw) as WorkflowSessionViewState;
		cachedState = parsed?.version === 1 && Array.isArray(parsed.composerDrafts) ? parsed : emptyState();
		return cachedState;
	} catch {
		cachedState = emptyState();
		return cachedState;
	}
}

function writeState(next: WorkflowSessionViewState): void {
	cachedState = next;

	if (!storageAvailable()) {
		return;
	}

	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Local draft restoration remains optional when browser storage is unavailable.
	}
}

function matchesDraft(
	draft: WorkflowSessionComposerViewDraft,
	tabID: string,
	sessionID: SessionID | undefined
): boolean {
	return draft.tabID === tabID && draft.sessionID === sessionID;
}

export function readWorkflowSessionComposerViewDraft(
	tabID: string,
	sessionID: SessionID | undefined
): WorkflowSessionComposerViewDraft | undefined {
	const draft = readState().composerDrafts.find(candidate => matchesDraft(candidate, tabID, sessionID));

	return draft ? structuredClone(draft) : undefined;
}

export function writeWorkflowSessionComposerViewDraft(draft: WorkflowSessionComposerViewDraft): void {
	const state = readState();
	const next = {
		...structuredClone(draft),
		updatedAt: new Date().toISOString(),
	};

	writeState({
		...state,
		composerDrafts: [
			...state.composerDrafts.filter(candidate => !matchesDraft(candidate, next.tabID, next.sessionID)),
			next,
		],
	});
}
