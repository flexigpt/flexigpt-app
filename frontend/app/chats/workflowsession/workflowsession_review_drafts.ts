import type { SessionID } from '@/spec/session/base_core';

import type { WorkflowSessionReviewOwner } from '@/chats/workflowsession/workflow_review_types';

interface WorkflowSessionReviewDraft {
	sessionID: SessionID;
	owner: WorkflowSessionReviewOwner;
	waitID: string;
	value: string;
	updatedAt: string;
}

interface WorkflowSessionReviewDraftState {
	version: 1;
	reviewDrafts: WorkflowSessionReviewDraft[];
}

const STORAGE_KEY = 'app.workflowsession.review-drafts.v1';

let cachedState: WorkflowSessionReviewDraftState | undefined;

function emptyState(): WorkflowSessionReviewDraftState {
	return {
		version: 1,
		reviewDrafts: [],
	};
}

function storageAvailable(): boolean {
	return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function readState(): WorkflowSessionReviewDraftState {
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

		const parsed = JSON.parse(raw) as WorkflowSessionReviewDraftState;
		cachedState = parsed?.version === 1 && Array.isArray(parsed.reviewDrafts) ? parsed : emptyState();
		return cachedState;
	} catch {
		cachedState = emptyState();
		return cachedState;
	}
}

function writeState(next: WorkflowSessionReviewDraftState): void {
	cachedState = next;

	if (!storageAvailable()) {
		return;
	}

	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Review text remains local presentation state.
	}
}

export function readWorkflowSessionReviewDraft(args: {
	sessionID: SessionID;
	owner: WorkflowSessionReviewOwner;
	waitID: string;
}): string | undefined {
	return readState().reviewDrafts.find(
		draft => draft.sessionID === args.sessionID && draft.owner === args.owner && draft.waitID === args.waitID
	)?.value;
}

export function writeWorkflowSessionReviewDraft(args: {
	sessionID: SessionID;
	owner: WorkflowSessionReviewOwner;
	waitID: string;
	value: string;
}): void {
	const state = readState();
	const next: WorkflowSessionReviewDraft = {
		...args,
		updatedAt: new Date().toISOString(),
	};

	writeState({
		...state,
		reviewDrafts: [
			...state.reviewDrafts.filter(
				draft => !(draft.sessionID === next.sessionID && draft.owner === next.owner && draft.waitID === next.waitID)
			),
			next,
		],
	});
}
