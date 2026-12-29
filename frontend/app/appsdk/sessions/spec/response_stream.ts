export interface SessionResponseStreamSource {
	subscribe: (callback: () => void) => () => void;
	getVersionSnapshot: () => number;
	getText: () => string;
	getThinking: () => string;
}

export interface SessionResponseStreamSnapshot {
	version: number;
	text: string;
	thinking: string;
}
