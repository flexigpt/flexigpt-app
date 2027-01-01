import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import type { DocumentTabPresentation } from '@/appsdk/app/components/tabs/document_tabs_page';
import type { TabsPersistence } from '@/appsdk/app/components/tabs/tabs_persistence';
import type { TabPolicy } from '@/appsdk/app/components/tabs/tabs_runtime';

import type { ReviewDocumentSnapshot } from '@/codereviews/session/review_document';
import { ReviewDocument } from '@/codereviews/session/review_document';

export interface ReviewTab extends DocumentTabPresentation {
	document: ReviewDocument;
}

function safeID(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 128 && /^[a-z0-9_-]+$/iu.test(value);
}

function makeTab(tabId: string, document: ReviewDocument): ReviewTab {
	const state = document.getSnapshot();

	return {
		tabId,
		document,
		title: state.session.title,
		sessionID: state.session.sessionID,
		isPersisted: state.session.persisted,
		isBusy: state.loading,
		dirty: false,
		composerDirty: false,
		recoveryCommandID: state.session.recovery?.commandID,
		changeVersion: 0,
	};
}

export function existingReviewTab(sessionID: string): ReviewTab {
	return makeTab(getUUIDv7(), new ReviewDocument({ sessionID, persisted: true }));
}

export const reviewTabsPolicy: TabPolicy<ReviewTab> = {
	createTab: () => makeTab(getUUIDv7(), new ReviewDocument()),
};

export function projectReviewTab(tab: ReviewTab, state: ReviewDocumentSnapshot, composerDirty: boolean): ReviewTab {
	if (tab.sessionID !== state.session.sessionID) {
		return tab;
	}

	const title = state.session.title;
	const isPersisted = state.session.persisted;
	const dirty = state.dirty;

	const isBusy = Boolean(
		state.loading ||
		state.sourceBusy ||
		state.pass ||
		state.saving ||
		state.acting ||
		state.session.busy ||
		state.session.modelBusy ||
		state.session.awaitingExecutionID
	);

	const recoveryCommandID = state.session.recovery?.commandID;
	const changeVersion = state.changeVersion + state.session.changeVersion;

	if (
		tab.title === title &&
		tab.isBusy === isBusy &&
		tab.isPersisted === isPersisted &&
		tab.dirty === dirty &&
		tab.composerDirty === composerDirty &&
		tab.recoveryCommandID === recoveryCommandID &&
		tab.changeVersion === changeVersion
	) {
		return tab;
	}

	return {
		...tab,
		title,
		isPersisted,
		isBusy,
		dirty,
		composerDirty,
		recoveryCommandID,
		changeVersion,
	};
}

export const reviewTabsPersistence: TabsPersistence<ReviewTab> = {
	key: 'app.codereviews.tabs.v1',
	version: 1,
	debounceMs: 250,

	encode(tab) {
		if (!tab.isPersisted && !tab.recoveryCommandID) {
			return {};
		}

		return {
			sessionID: tab.sessionID,
			persisted: tab.isPersisted,
			...(tab.recoveryCommandID ? { recoveryCommandID: tab.recoveryCommandID } : {}),
		};
	},

	decode(tabId, data) {
		if (!safeID(tabId)) {
			return null;
		}

		if (data.sessionID === undefined) {
			return makeTab(tabId, new ReviewDocument());
		}

		if (!safeID(data.sessionID)) {
			return null;
		}

		const recoveryCommandID = safeID(data.recoveryCommandID) ? data.recoveryCommandID : undefined;

		if (data.persisted !== true && !recoveryCommandID) {
			return null;
		}

		return makeTab(
			tabId,
			new ReviewDocument({
				sessionID: data.sessionID,
				persisted: data.persisted === true,
				recoveryCommandID,
			})
		);
	},
};
