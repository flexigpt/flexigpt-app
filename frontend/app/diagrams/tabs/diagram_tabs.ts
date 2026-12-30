import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import type { TabsPersistence } from '@/appsdk/app/components/tabs/tabs_persistence';
import type { TabPolicy } from '@/appsdk/app/components/tabs/tabs_runtime';

import type { DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import { DiagramSession, diagramSourceDirty } from '@/diagrams/session/diagram_session';

export interface DiagramTab {
	tabId: string;
	document: DiagramSession;
	title: string;
	dirty: boolean;
	composerDirty: boolean;
	isBusy: boolean;
	isPersisted: boolean;
	sessionID: string;
	recoveryCommandID?: string;
	changeVersion: number;
}

function newTabRecord(tabId: string, document: DiagramSession): DiagramTab {
	const state = document.getSnapshot();

	return {
		tabId,
		document,
		title: state.title,
		sessionID: state.sessionID,
		dirty: false,
		composerDirty: false,
		isBusy: state.phase === 'loading',
		isPersisted: state.persisted,
		recoveryCommandID: state.recovery?.commandID,
		changeVersion: state.changeVersion,
	};
}

function createDiagramTab(): DiagramTab {
	return newTabRecord(getUUIDv7(), new DiagramSession());
}

export function createExistingDiagramTab(sessionID: string): DiagramTab {
	return newTabRecord(
		getUUIDv7(),
		new DiagramSession({
			sessionID,
			persisted: true,
		})
	);
}

export function projectDiagramTab(
	tab: DiagramTab,
	state: DiagramSessionSnapshot,
	hasAttachmentDraft: boolean
): DiagramTab {
	const dirty = diagramSourceDirty(state);

	const composerDirty =
		Boolean(state.prompt.trim()) || hasAttachmentDraft || state.handles.length > 0 || state.removedHandles.length > 0;

	const isBusy =
		state.busy ||
		state.validating ||
		state.modelBusy ||
		state.phase === 'loading' ||
		Boolean(state.awaitingExecutionID);

	const recoveryCommandID = state.recovery?.commandID;

	if (
		tab.title === state.title &&
		tab.isBusy === isBusy &&
		tab.dirty === dirty &&
		tab.composerDirty === composerDirty &&
		tab.isPersisted === state.persisted &&
		tab.recoveryCommandID === recoveryCommandID &&
		tab.changeVersion === state.changeVersion
	) {
		return tab;
	}

	return {
		...tab,
		title: state.title,
		dirty,
		composerDirty,
		isBusy,
		isPersisted: state.persisted,
		recoveryCommandID,
		changeVersion: state.changeVersion,
	};
}

export const diagramTabsPolicy: TabPolicy<DiagramTab> = {
	createTab: createDiagramTab,
};

function safeID(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(value);
}

export const diagramTabsPersistence: TabsPersistence<DiagramTab> = {
	key: 'app.diagrams.tabs.v1',
	version: 1,
	debounceMs: 250,

	encode(tab) {
		if (!tab.isPersisted && !tab.recoveryCommandID) {
			return {};
		}

		return {
			sessionID: tab.sessionID,
			...(tab.recoveryCommandID ? { recoveryCommandID: tab.recoveryCommandID } : {}),
		};
	},

	decode(tabId, data) {
		if (!safeID(tabId)) {
			return null;
		}

		if (data.sessionID === undefined) {
			return newTabRecord(tabId, new DiagramSession());
		}

		if (!safeID(data.sessionID)) {
			return null;
		}

		return newTabRecord(
			tabId,
			new DiagramSession({
				sessionID: data.sessionID,
				persisted: true,
				...(safeID(data.recoveryCommandID) ? { recoveryCommandID: data.recoveryCommandID } : {}),
			})
		);
	},
};
