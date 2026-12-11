import type {
	Continuation,
	ConversationMessage,
	ConversationProjection,
	ModelOperation,
	Session,
	SessionSnapshot,
	Turn,
	TurnSnapshot,
} from '@/spec/session/base';
import type { MCPAppContextContent, MCPAppContextUpdate } from '@/spec/session/base_mcp';

import {
	projectContinuationEnums,
	projectConversationMessageEnums,
	projectConversationProjectionEnums,
	projectModelOperationEnums,
	projectSessionEnums,
	projectSessionSnapshotEnums,
	projectTurnSnapshotEnums,
} from '@/apis/wailsapi/session_enum_projection';
import { fromWails, goBytesFromWails } from '@/apis/wailsapi/transport';

function appContextUpdateFromWails(value: unknown, operation: string): MCPAppContextUpdate {
	const update = value as Record<string, unknown>;

	if (Array.isArray(update.content)) {
		update.content.forEach((contentValue, index) => {
			const content = contentValue as MCPAppContextContent & Record<string, unknown>;
			content.data = goBytesFromWails(content.data, `${operation}.content[${index}].data`);
		});
	}

	return fromWails<MCPAppContextUpdate>(value);
}

export function sessionConversationMessageFromWails(value: unknown, operation: string): ConversationMessage {
	const message = value as Record<string, unknown>;

	if (Array.isArray(message.appContext)) {
		message.appContext.forEach((context, index) => {
			appContextUpdateFromWails(context, `${operation}.appContext[${index}]`);
		});
	}

	projectConversationMessageEnums(value, operation);
	return fromWails<ConversationMessage>(value);
}

function continuationFromWails(value: unknown, operation: string): Continuation {
	const continuation = value as Record<string, unknown>;

	if (Array.isArray(continuation.appContext)) {
		continuation.appContext.forEach((context, index) => {
			appContextUpdateFromWails(context, `${operation}.appContext[${index}]`);
		});
	}

	projectContinuationEnums(value, operation);
	return fromWails<Continuation>(value);
}

function modelOperationFromWails(value: unknown, operation: string): ModelOperation {
	const modelOperation = value as Record<string, unknown>;
	sessionConversationMessageFromWails(modelOperation.current, `${operation}.current`);

	if (Array.isArray(modelOperation.history)) {
		modelOperation.history.forEach((message, index) => {
			sessionConversationMessageFromWails(message, `${operation}.history[${index}]`);
		});
	}

	projectModelOperationEnums(value, operation);
	return fromWails<ModelOperation>(value);
}

export function sessionFromWails(value: unknown, operation: string): Session {
	const session = value as Record<string, unknown>;
	const conversation = session.conversation as Record<string, unknown>;

	if (Array.isArray(conversation.messages)) {
		conversation.messages.forEach((message, index) => {
			sessionConversationMessageFromWails(message, `${operation}.conversation.messages[${index}]`);
		});
	}

	if (Array.isArray(session.turns)) {
		session.turns.forEach((turn, index) => {
			sessionTurnFromWails(turn, `${operation}.turns[${index}]`);
		});
	}

	projectSessionEnums(value, operation);
	return fromWails<Session>(value);
}

function sessionTurnFromWails(value: unknown, operation: string): Turn {
	const turn = value as Record<string, unknown>;

	if (Array.isArray(turn.transcript)) {
		turn.transcript.forEach((message, index) => {
			sessionConversationMessageFromWails(message, `${operation}.transcript[${index}]`);
		});
	}

	continuationFromWails(turn.continuation, `${operation}.continuation`);

	if (Array.isArray(turn.modelOperations)) {
		turn.modelOperations.forEach((modelOperation, index) => {
			modelOperationFromWails(modelOperation, `${operation}.modelOperations[${index}]`);
		});
	}

	return fromWails<Turn>(value);
}

export function sessionSnapshotFromWails(value: unknown, operation: string): SessionSnapshot {
	const snapshot = value as Record<string, unknown>;
	sessionFromWails(snapshot.session, `${operation}.session`);

	if (Array.isArray(snapshot.turns)) {
		snapshot.turns.forEach((turn, index) => {
			sessionTurnFromWails(turn, `${operation}.turns[${index}]`);
		});
	}

	projectSessionSnapshotEnums(value, operation);
	return fromWails<SessionSnapshot>(value);
}

export function sessionTurnSnapshotFromWails(value: unknown, operation: string): TurnSnapshot {
	const snapshot = value as Record<string, unknown>;
	sessionTurnFromWails(snapshot.turn, `${operation}.turn`);
	projectTurnSnapshotEnums(value, operation);
	return fromWails<TurnSnapshot>(value);
}

export function sessionConversationProjectionFromWails(value: unknown, operation: string): ConversationProjection {
	const projection = value as Record<string, unknown>;

	if (Array.isArray(projection.messages)) {
		projection.messages.forEach((message, index) => {
			sessionConversationMessageFromWails(message, `${operation}.messages[${index}]`);
		});
	}

	projectConversationProjectionEnums(value, operation);
	return fromWails<ConversationProjection>(value);
}
