// appsdk/contexts/app_content.ts

import type { JSONValue } from '@/appsdk/jsonschema/json';
import type { TextRange } from '@/appsdk/utils/text/text_range';

/** Content forms exposed to ordinary application renderers. */
export enum AppContentKind {
	Text = 'text',
	Image = 'image',
	File = 'file',
	JSON = 'json',
	Link = 'link',
	Refusal = 'refusal',
	Unsupported = 'unsupported',
}

/** Existing media forms are retained; no asset-store migration is required. */
export enum AppMediaSourceKind {
	URL = 'url',
	Base64 = 'base64',
}

/**
 * Normalized media.
 *
 * URL requires url. Base64 requires base64Data.
 * The adapter performs any transport decoding before returning this record.
 */
export interface AppMedia {
	readonly sourceKind: AppMediaSourceKind;
	readonly displayName: string;
	readonly mediaType: string;
	readonly url?: string;
	readonly base64Data?: string;
}

/**
 * Citation against the associated public text.
 *
 * range is supplied only when its positions are known in that text.
 * Provider-private citation tokens are not included.
 */
export interface AppCitation {
	readonly url: string;
	readonly title?: string;
	readonly citedText?: string;
	readonly range?: TextRange;
}

/**
 * Exactly the payload appropriate to kind is supplied.
 *
 * Text and Refusal use text.
 * Image and File use media.
 * JSON uses value, including explicit null.
 * Link uses url and an optional label.
 * Unsupported uses label and explanation.
 *
 * Unknown content must not silently become an empty successful answer.
 */
export interface AppContentBlock {
	readonly key: string;
	readonly kind: AppContentKind;
	readonly text?: string;
	readonly media?: AppMedia;
	readonly value?: JSONValue;
	readonly url?: string;
	readonly label?: string;
	readonly explanation?: string;
	readonly citations?: readonly AppCitation[];
}

/** Only user-visible reasoning supplied by the backend is projected. */
export enum AppReasoningKind {
	Summary = 'summary',
	VisibleText = 'visibleText',
}

/** Continuation fingerprints, signatures, and encrypted state are excluded. */
export interface AppReasoningText {
	readonly kind: AppReasoningKind;
	readonly text: string;
}
