/**
 * Well-known ReadFile encoding strings.
 *
 * `ReadFileArgs.encoding` intentionally remains `string`. This object gives
 * UI callers stable values without converting the transport field to an enum.
 */
/** @public */
export const ReadFileEncoding = Object.freeze({
	Text: 'text',
	Binary: 'binary',
} as const);

/** @public */
export type ReadFileKnownEncoding = (typeof ReadFileEncoding)[keyof typeof ReadFileEncoding];

/**
 * Arguments accepted by the backend ReadFile operation.
 */
export interface ReadFileArgs {
	/**
	 * Path of the file to read.
	 */
	path: string;

	/**
	 * Return mode. `text` reads UTF-8 text-like files and extracts PDF text.
	 * `binary` returns an image or file output with base64 data instead of
	 * plain text. The backend default is `text`.
	 */
	encoding?: string;
}
