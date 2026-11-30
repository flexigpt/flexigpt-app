import type {
	SessionV3CommandReceipt,
	SessionV3ExecutionListItem,
	SessionV3ExecutionOutcome,
	SessionV3RuntimeEvent,
	SessionV3SemanticSessionExport,
	SessionV3SessionListItem,
	SessionV3SessionPage,
} from '@/spec/sessionv3';
import { SessionV3ExecutionOutcomeKind, SessionV3ExecutionState, SessionV3RuntimeEventKind } from '@/spec/sessionv3';

import {
	enumFromWails,
	optionalWailsString,
	requiredObject,
	requireWailsBoolean,
	requireWailsFiniteNumber,
	requireWailsString,
	stringArrayFromWails,
	wailsObjectArrayOrEmpty,
} from '@/apis/wailsapi/transport';

/**
 * Durable V3 projections are backend-produced documents. The bridge verifies
 * the transport envelope and translates direct enum boundaries, but does not
 * duplicate backend document validation in the frontend.
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export function sessionV3ProjectionFromWails<T extends object>(value: unknown, operation: string): T {
	return requiredObject<T>(value, operation);
}

export function sessionV3ProjectionArrayFromWails<T extends object>(value: unknown, operation: string): T[] {
	return wailsObjectArrayOrEmpty<T>(value, operation);
}

export function sessionV3CommandReceiptFromWails(value: unknown, operation: string): SessionV3CommandReceipt {
	const receipt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		commandID: requireWailsString(receipt.commandID, `${operation}.commandID`),
		accepted: requireWailsBoolean(receipt.accepted, `${operation}.accepted`),
		duplicate:
			receipt.duplicate === null || receipt.duplicate === undefined
				? undefined
				: requireWailsBoolean(receipt.duplicate, `${operation}.duplicate`),
		sessionID: optionalWailsString(receipt.sessionID, `${operation}.sessionID`),
		executionID: optionalWailsString(receipt.executionID, `${operation}.executionID`),
		sessionRevision:
			receipt.sessionRevision === null || receipt.sessionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.sessionRevision, `${operation}.sessionRevision`),
		executionRevision:
			receipt.executionRevision === null || receipt.executionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.executionRevision, `${operation}.executionRevision`),
		activityIDs: stringArrayFromWails(receipt.activityIDs, `${operation}.activityIDs`),
		workItemIDs: stringArrayFromWails(receipt.workItemIDs, `${operation}.workItemIDs`),
		waitIDs: stringArrayFromWails(receipt.waitIDs, `${operation}.waitIDs`),
		appInstanceIDs: stringArrayFromWails(receipt.appInstanceIDs, `${operation}.appInstanceIDs`),
		message: optionalWailsString(receipt.message, `${operation}.message`),
	};
}

export function sessionV3RuntimeEventFromWails(value: unknown, operation: string): SessionV3RuntimeEvent {
	const envelope = requiredObject<Record<string, unknown>>(value, operation);
	const event =
		typeof envelope.sessionID === 'string'
			? envelope
			: requiredObject<Record<string, unknown>>(envelope.data, `${operation}.data`);

	return {
		sessionID: requireWailsString(event.sessionID, `${operation}.sessionID`),
		executionID: optionalWailsString(event.executionID, `${operation}.executionID`),
		sequence: requireWailsFiniteNumber(event.sequence, `${operation}.sequence`),
		kind: enumFromWails(event.kind, SessionV3RuntimeEventKind, `${operation}.kind`),
		at: requireWailsString(event.at, `${operation}.at`),
	};
}

function executionListItemFromWails(value: unknown, operation: string): SessionV3ExecutionListItem {
	const item = requiredObject<Record<string, unknown>>(value, operation);
	const outcome =
		item.outcome === null || item.outcome === undefined
			? undefined
			: requiredObject<Record<string, unknown>>(item.outcome, `${operation}.outcome`);
	const projectedItem = item as unknown as SessionV3ExecutionListItem;
	const projectedOutcome: SessionV3ExecutionOutcome | undefined =
		outcome === undefined
			? undefined
			: ({
					...outcome,
					kind: enumFromWails(outcome.kind, SessionV3ExecutionOutcomeKind, `${operation}.outcome.kind`),
				} as unknown as SessionV3ExecutionOutcome);

	return {
		...projectedItem,
		state: enumFromWails(item.state, SessionV3ExecutionState, `${operation}.state`),
		...(projectedOutcome === undefined
			? {}
			: {
					outcome: projectedOutcome,
				}),
	};
}

export function sessionV3SessionPageFromWails(value: unknown, operation: string): SessionV3SessionPage {
	const page = requiredObject<Record<string, unknown>>(value, operation);

	return {
		items: wailsObjectArrayOrEmpty<SessionV3SessionListItem>(page.items, `${operation}.items`),
		nextPageToken: optionalWailsString(page.nextPageToken, `${operation}.nextPageToken`) || undefined,
	};
}

export function sessionV3ExecutionListFromWails(value: unknown, operation: string): SessionV3ExecutionListItem[] {
	return wailsObjectArrayOrEmpty(value, operation).map((item, index) =>
		executionListItemFromWails(item, `${operation}[${index}]`)
	);
}

export function sessionV3SemanticSessionExportFromWails(
	value: unknown,
	operation: string
): SessionV3SemanticSessionExport {
	return requiredObject<SessionV3SemanticSessionExport>(value, operation);
}
