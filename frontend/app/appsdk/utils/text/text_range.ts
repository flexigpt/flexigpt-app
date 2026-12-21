// appsdk/utils/text/text_range.ts

/** UTF-16 offsets into an identified source string; end is exclusive. */
export interface TextRange {
	readonly start: number;
	readonly end: number;
}
