/**
 * Well-known FetchURL encoding strings.
 *
 * `FetchURLArgs.encoding` intentionally remains `string`. This object gives
 * UI callers stable values without adding Wails enum coercion.
 */

/** @public */
export const FetchURLEncoding = Object.freeze({
	Auto: 'auto',
	Text: 'text',
	Binary: 'binary',
} as const);

/** @public */
export type FetchURLKnownEncoding = (typeof FetchURLEncoding)[keyof typeof FetchURLEncoding];

/**
 * Arguments accepted by the backend FetchURL operation.
 */
export interface FetchURLArgs {
	/**
	 * Absolute HTTP or HTTPS URL to fetch.
	 */
	url: string;

	/**
	 * Return mode. `auto` returns compact text for HTML, text, and PDF
	 * responses, and image or file output for binary responses. `text` forces
	 * readable text. `binary` returns base64 image or file output.
	 *
	 * The backend default is `auto`.
	 */
	encoding?: string;

	/**
	 * Maximum number of text characters to return. This applies only to text
	 * output. The backend default is 5000. Valid values are 1 through 100000.
	 */
	maxLength?: number;

	/**
	 * Character index at which text output starts. Use the next index from a
	 * truncated result to continue. The backend default is 0.
	 */
	startIndex?: number;

	/**
	 * For HTML and text responses, return decoded raw text instead of readable
	 * Markdown extraction. The backend default is false.
	 */
	raw?: boolean;
}
