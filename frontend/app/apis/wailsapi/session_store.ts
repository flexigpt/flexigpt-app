import type { Session, SessionTurnSnapshot } from '@/spec/session';
import type { SessionID, TurnID } from '@/spec/session_base';
import type {
	SessionStoreConversationProjection,
	SessionStoreListSessionsRequest,
	SessionStoreListTurnsRequest,
	SessionStoreSearchSessionsRequest,
	SessionStoreSessionPage,
	SessionStoreTurnListItem,
} from '@/spec/sessionstore';

import type { ISessionStoreAPI } from '@/apis/interface';
import {
	sessionConversationProjectionFromWails,
	sessionFromWails,
	sessionStoreSessionPageFromWails,
	sessionTurnListItemFromWails,
	sessionTurnSnapshotFromWails,
} from '@/apis/wailsapi/session_projection';
import { wailsObjectArrayOrEmpty } from '@/apis/wailsapi/transport';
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
	async readSession(sessionID: SessionID): Promise<Session> {
		return sessionFromWails(await ReadSession(sessionID as Parameters<typeof ReadSession>[0]), 'ReadSession');
	}

	async readConversation(sessionID: SessionID): Promise<SessionStoreConversationProjection> {
		const resp = await ReadConversation(sessionID as Parameters<typeof ReadConversation>[0]);
		return sessionConversationProjectionFromWails(resp, 'ReadConversation');
	}

	async readTurn(sessionID: SessionID, turnID: TurnID): Promise<SessionTurnSnapshot> {
		return sessionTurnSnapshotFromWails(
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

	async listTurns(request: SessionStoreListTurnsRequest): Promise<SessionStoreTurnListItem[]> {
		return wailsObjectArrayOrEmpty(await ListTurns(request as Parameters<typeof ListTurns>[0]), 'ListTurns').map(
			(value, index) => sessionTurnListItemFromWails(value, `ListTurns[${index}]`)
		);
	}

	async exportSession(sessionID: SessionID): Promise<Session> {
		return sessionFromWails(await ExportSession(sessionID as Parameters<typeof ExportSession>[0]), 'ExportSession');
	}
}
