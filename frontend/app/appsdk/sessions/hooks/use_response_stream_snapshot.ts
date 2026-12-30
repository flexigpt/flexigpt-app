import { useSyncExternalStore } from 'react';

import type {
	SessionResponseStreamSnapshot,
	SessionResponseStreamSource,
} from '@/appsdk/sessions/spec/response_stream';

const EMPTY_STREAM_SUBSCRIBE =
	(_callback: () => void): (() => void) =>
	() => {};

const EMPTY_STREAM_VERSION = () => 0;

const EMPTY_STREAM_SNAPSHOT: SessionResponseStreamSnapshot = {
	version: 0,
	text: '',
	thinking: '',
};

export function useSessionResponseStreamSnapshot(
	source: SessionResponseStreamSource | undefined,
	enabled: boolean
): SessionResponseStreamSnapshot {
	const activeSource = enabled ? source : undefined;

	const version = useSyncExternalStore(
		activeSource?.subscribe ?? EMPTY_STREAM_SUBSCRIBE,
		activeSource?.getVersionSnapshot ?? EMPTY_STREAM_VERSION,
		EMPTY_STREAM_VERSION
	);

	if (!activeSource) {
		return EMPTY_STREAM_SNAPSHOT;
	}

	return {
		version,
		text: activeSource.getText(),
		thinking: activeSource.getThinking(),
	};
}
