import type { Session, SessionRunSnapshot } from '@/spec/session';
import type { SessionID } from '@/spec/session_base';
import type {
	SessionStoreConversationProjection,
	SessionStoreListSessionRunsRequest,
	SessionStoreListSessionsRequest,
	SessionStoreRunListItem,
	SessionStoreSearchSessionsRequest,
	SessionStoreSessionPage,
} from '@/spec/sessionstore';

import type { ISessionStoreAPI } from '@/apis/interface';
import {
	sessionFromWails,
	sessionRunSnapshotFromWails,
	sessionStoreConversationProjectionFromWails,
	sessionStoreRunListItemFromWails,
	sessionStoreSessionPageFromWails,
} from '@/apis/wailsapi/session_projection';
import { requireWailsString, wailsObjectArrayOrEmpty } from '@/apis/wailsapi/transport';
import {
	ExportSession,
	ListSessions,
	ListTurns,
	ReadConversation,
	ReadSession,
	ReadTurn,
	SearchSessions,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/sessionstorewrapper';

export class WailsSessionStoreAPI implements ISessionStoreAPI {
	async readSession(sessionID: SessionID, _forceFetch = false): Promise<Session> {
		return sessionFromWails(await ReadSession(sessionID as Parameters<typeof ReadSession>[0]), 'ReadSession');
	}

	async readConversation(sessionID: SessionID, _forceFetch = false): Promise<SessionStoreConversationProjection> {
		return sessionStoreConversationProjectionFromWails(
			await ReadConversation(sessionID as Parameters<typeof ReadConversation>[0]),
			'ReadConversation'
		);
	}

	async readRun(sessionID: SessionID, turnID: string, _forceFetch = false): Promise<SessionRunSnapshot> {
		return sessionRunSnapshotFromWails(
			await ReadTurn(sessionID as Parameters<typeof ReadTurn>[0], turnID as Parameters<typeof ReadTurn>[1]),
			'ReadTurn'
		);
	}

	async listSessions(request: SessionStoreListSessionsRequest = {}): Promise<SessionStoreSessionPage> {
		return sessionStoreSessionPageFromWails(
			await ListSessions(request as Parameters<typeof ListSessions>[0]),
			'ListSessions'
		);
	}

	async searchSessions(request: SessionStoreSearchSessionsRequest): Promise<SessionStoreSessionPage> {
		return sessionStoreSessionPageFromWails(
			await SearchSessions(request as Parameters<typeof SearchSessions>[0]),
			'SearchSessions'
		);
	}

	async listSessionRuns(request: SessionStoreListSessionRunsRequest): Promise<SessionStoreRunListItem[]> {
		return wailsObjectArrayOrEmpty(await ListTurns(request as Parameters<typeof ListTurns>[0]), 'ListTurns').map(
			(value, index) => sessionStoreRunListItemFromWails(value, `ListTurns[${index}]`)
		);
	}

	async exportSession(sessionID: SessionID): Promise<string> {
		return requireWailsString(await ExportSession(sessionID as Parameters<typeof ExportSession>[0]), 'ExportSession');
	}
}
