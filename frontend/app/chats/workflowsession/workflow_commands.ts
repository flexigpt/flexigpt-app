import { isSessionActionTransition } from '@/appsdk/sessions/lib/workflow_session_commands';

import { chatDiagnostics } from '@/chats/lib/chat_diagnostics';

export function isChatActionTransition(cause: unknown): boolean {
	return isSessionActionTransition(cause);
}

const reported = new WeakSet<Error>();

export function reportChatFailure(
	event: string,
	cause: unknown,
	fields?: Parameters<typeof chatDiagnostics.reportError>[2]
): Error {
	const error = cause instanceof Error ? cause : new Error('Chat request failed.', { cause });
	if (!isChatActionTransition(error) && !reported.has(error)) {
		reported.add(error);
		chatDiagnostics.reportError(event, error, fields);
	}
	return error;
}
