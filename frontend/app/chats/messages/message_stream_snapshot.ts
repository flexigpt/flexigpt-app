import { useSyncExternalStore } from 'react';

export interface MessageStreamSource {
	subscribe: (callback: () => void) => () => void;
	getVersionSnapshot: () => number;
	getText: () => string;
	getThinking: () => string;
}

export interface MessageStreamSnapshot {
	version: number;
	text: string;
	thinking: string;
}

const EMPTY_STREAM_SUBSCRIBE =
	(_callback: () => void): (() => void) =>
	() => {};
const EMPTY_STREAM_VERSION = () => 0;
const EMPTY_STREAM_SNAPSHOT: MessageStreamSnapshot = {
	version: 0,
	text: '',
	thinking: '',
};

export function useMessageStreamSnapshot(
	source: MessageStreamSource | undefined,
	enabled: boolean
): MessageStreamSnapshot {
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
