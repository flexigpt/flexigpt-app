/**
 * Messages exchanged between the highlighting service and its worker.
 *
 * Keeping the protocol in a separate type-only module prevents the UI
 * from importing Shiki or executing worker initialization code.
 */
export interface HighlightRequest {
	id: number;
	code: string;
	lang: string;
}

export interface HighlightSuccess {
	id: number;
	html: string;
}

export interface HighlightFailure {
	id: number;
	error: string;
}

export type HighlightResponse = HighlightSuccess | HighlightFailure;
