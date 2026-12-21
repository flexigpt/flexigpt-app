// appsdk/utils/json/json_utils_interface.ts

import type { JSONSchema, JSONValue } from '@/appsdk/jsonschema/json';

/** Utility outcomes do not conflate unsupported validation with success. */
export enum JSONUtilityState {
	Succeeded = 'succeeded',
	Invalid = 'invalid',
	LimitExceeded = 'limitExceeded',
	Unsupported = 'unsupported',
}

/** Location and explanation of a parsing or validation issue. */
export interface JSONUtilityIssue {
	readonly code: string;
	readonly message: string;
	readonly pointer?: string;
	readonly line?: number;
	readonly column?: number;
}

/** Succeeded requires value. Other states contain explanatory issues. */
export interface JSONUtilityResult<T> {
	readonly state: JSONUtilityState;
	readonly value?: T;
	readonly issues: readonly JSONUtilityIssue[];
}

/** Local schema-validation dialects supported by the utility implementation. */
export enum JSONSchemaDialect {
	Draft7 = 'draft7',
	Draft202012 = 'draft202012',
}

/** Distinguishes a missing value from a present JSON null. */
export interface JSONPointerRead {
	readonly found: boolean;
	readonly value?: JSONValue;
}

/** JSON-pointer mutations are explicit and do not modify the source object. */
export enum JSONPointerChangeKind {
	Set = 'set',
	Remove = 'remove',
}

/** Set requires value. Remove excludes value. */
export interface JSONPointerChange {
	readonly kind: JSONPointerChangeKind;
	readonly pointer: string;
	readonly value?: JSONValue;
}

/**
 * Pure JSON operations.
 *
 * No method guesses whether a native string or numeric array contains encoded
 * JSON. Encoded text/bytes are parsed only through an explicitly selected method.
 */
export interface IJSONUtilities {
	readonly supportedDialects: readonly JSONSchemaDialect[];

	parse(request: { readonly text: string; readonly maxCharacters?: number }): JSONUtilityResult<JSONValue>;

	parseUTF8(request: { readonly bytes: Uint8Array; readonly maxBytes?: number }): JSONUtilityResult<JSONValue>;

	stringify(request: {
		readonly value: JSONValue;
		readonly indentation?: number;
		readonly maxCharacters?: number;
	}): JSONUtilityResult<string>;

	/**
	 * Advisory local validation.
	 * It does not coerce values, insert defaults, fetch external schemas,
	 * or replace authoritative backend admission.
	 */
	validate(request: {
		readonly value: JSONValue;
		readonly schema: JSONSchema;
		readonly dialect: JSONSchemaDialect;
	}): JSONUtilityResult<JSONValue>;

	readPointer(request: { readonly value: JSONValue; readonly pointer: string }): JSONPointerRead;

	applyPointerChange(request: {
		readonly value: JSONValue;
		readonly change: JSONPointerChange;
	}): JSONUtilityResult<JSONValue>;
}
