import { escapeJSONPointerSegment, jsonPointerTokens, jsonPointerValue } from '@/lib/jsonschema_utils';
import { isRecord, omitManyKeys } from '@/lib/obj_utils';

import type { JSONSchema, JSONValue } from '@/appsdk/jsonschema/json';
import type {
	IJSONUtilities,
	JSONPointerChange,
	JSONUtilityIssue,
	JSONUtilityResult,
} from '@/appsdk/utils/json/json_utils_interface';
import {
	JSONPointerChangeKind,
	JSONUtilityState,
	JSONSchemaDialect as SchemaDialect,
} from '@/appsdk/utils/json/json_utils_interface';

function cloneJSONValue<T extends JSONValue | undefined>(value: T): T {
	if (Array.isArray(value)) {
		return value.map(item => cloneJSONValue(item)) as T;
	}
	if (isRecord(value)) {
		const output: Record<string, JSONValue | undefined> = {};
		for (const [key, item] of Object.entries<JSONValue | undefined>(value)) {
			output[key] = cloneJSONValue(item);
		}
		return output as T;
	}

	return value;
}

function deepEqual(left: JSONValue | undefined, right: JSONValue | undefined): boolean {
	if (left === right) {
		return true;
	}
	if (left === undefined || right === undefined) {
		return false;
	}
	if (Array.isArray(left) || Array.isArray(right)) {
		if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
			return false;
		}
		return left.every((item, index) => deepEqual(item, right[index]));
	}
	if (isRecord(left) && isRecord(right)) {
		const leftKeys = Object.keys(left);
		const rightKeys = Object.keys(right);
		if (leftKeys.length !== rightKeys.length) {
			return false;
		}
		return leftKeys.every(key => Object.hasOwn(right, key) && deepEqual(left[key], right[key]));
	}

	return false;
}

function typeMatches(value: JSONValue | undefined, expected: string): boolean {
	if (expected === 'integer') {
		return typeof value === 'number' && Number.isInteger(value);
	}
	if (expected === 'number') {
		return typeof value === 'number';
	}
	if (expected === 'object') {
		return isRecord(value);
	}
	if (expected === 'array') {
		return Array.isArray(value);
	}
	if (expected === 'null') {
		return value === null;
	}
	if (expected === 'boolean') {
		return typeof value === 'boolean';
	}
	if (expected === 'string') {
		return typeof value === 'string';
	}

	return true;
}

function combineStates(left: JSONUtilityState, right: JSONUtilityState): JSONUtilityState {
	if (left === JSONUtilityState.LimitExceeded || right === JSONUtilityState.LimitExceeded) {
		return JSONUtilityState.LimitExceeded;
	}
	if (left === JSONUtilityState.Invalid || right === JSONUtilityState.Invalid) {
		return JSONUtilityState.Invalid;
	}
	if (left === JSONUtilityState.Unsupported || right === JSONUtilityState.Unsupported) {
		return JSONUtilityState.Unsupported;
	}
	return JSONUtilityState.Succeeded;
}

function schemaStateFromIssues(issues: readonly JSONUtilityIssue[]): JSONUtilityState {
	if (issues.some(issue => issue.code.startsWith('unsupported'))) {
		return JSONUtilityState.Unsupported;
	}
	if (issues.some(issue => issue.code === 'limit-exceeded')) {
		return JSONUtilityState.LimitExceeded;
	}
	return issues.length > 0 ? JSONUtilityState.Invalid : JSONUtilityState.Succeeded;
}

function validateSchema(
	value: JSONValue | undefined,
	schema: JSONSchema,
	pointer: string,
	root: JSONSchema,
	issues: JSONUtilityIssue[],
	depth: number
): JSONUtilityState {
	if (depth > 64) {
		issues.push({
			code: 'limit-exceeded',
			message: 'Schema validation exceeded the maximum depth.',
			pointer,
		});
		return JSONUtilityState.LimitExceeded;
	}

	if (typeof schema === 'boolean') {
		if (schema) {
			return JSONUtilityState.Succeeded;
		}
		issues.push({
			code: 'schema-false',
			message: 'The schema rejects all values.',
			pointer,
		});
		return JSONUtilityState.Invalid;
	}

	if (!isRecord(schema)) {
		issues.push({
			code: 'invalid-schema',
			message: 'The schema must be a boolean or a JSON object.',
			pointer,
		});
		return JSONUtilityState.Invalid;
	}

	if (typeof schema.$ref === 'string') {
		const ref = schema.$ref;
		if (!ref.startsWith('#')) {
			issues.push({
				code: 'unsupported-ref',
				message: 'External schema references are not supported.',
				pointer,
			});
			return JSONUtilityState.Unsupported;
		}
		const target = jsonPointerValue(root, ref.slice(1));
		if (target === undefined) {
			issues.push({
				code: 'invalid-ref',
				message: `Local schema reference ${ref} was not found.`,
				pointer,
			});
			return JSONUtilityState.Invalid;
		}
		if (typeof target !== 'boolean' && !isRecord(target)) {
			issues.push({
				code: 'invalid-ref',
				message: `Local schema reference ${ref} does not identify a schema.`,
				pointer,
			});
			return JSONUtilityState.Invalid;
		}

		return validateSchema(value, target as JSONSchema, pointer, root, issues, depth + 1);
	}

	if (value === undefined) {
		issues.push({
			code: 'undefined-value',
			message: 'Undefined is not a JSON value.',
			pointer,
		});
		return JSONUtilityState.Invalid;
	}

	let state: JSONUtilityState = JSONUtilityState.Succeeded;
	const merge = (next: JSONUtilityState) => {
		state = combineStates(state, next);
	};

	if (schema.type !== undefined) {
		const expected = Array.isArray(schema.type) ? schema.type : [schema.type];
		const valid = expected.some(item => typeof item === 'string' && typeMatches(value, item));
		if (!valid) {
			issues.push({
				code: 'type',
				message: `Expected type ${expected.map(String).join(' or ')}.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
	}

	if (Array.isArray(schema.enum)) {
		const valid = schema.enum.some(item => deepEqual(value, item as JSONValue));
		if (!valid) {
			issues.push({
				code: 'enum',
				message: 'The value is not one of the allowed enum values.',
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
	}

	if (Object.hasOwn(schema, 'const') && !deepEqual(value, schema.const as JSONValue)) {
		issues.push({
			code: 'const',
			message: 'The value does not match the const value.',
			pointer,
		});
		merge(JSONUtilityState.Invalid);
	}

	if (Array.isArray(schema.allOf)) {
		for (const subschema of schema.allOf) {
			merge(validateSchema(value, subschema as JSONSchema, pointer, root, issues, depth + 1));
		}
	}

	if (Array.isArray(schema.anyOf)) {
		let valid = false;
		let fallbackIssues: JSONUtilityIssue[] = [];
		for (const subschema of schema.anyOf) {
			const branchIssues: JSONUtilityIssue[] = [];
			const branchState = validateSchema(value, subschema as JSONSchema, pointer, root, branchIssues, depth + 1);
			if (branchState === JSONUtilityState.Succeeded) {
				valid = true;
				break;
			}
			if (fallbackIssues.length === 0) {
				fallbackIssues = branchIssues;
			}
		}
		if (!valid) {
			issues.push(...fallbackIssues);
			if (fallbackIssues.length === 0) {
				issues.push({
					code: 'anyOf',
					message: 'The value does not satisfy any allowed schema.',
					pointer,
				});
			}
			merge(JSONUtilityState.Invalid);
		}
	}

	if (Array.isArray(schema.oneOf)) {
		let validCount = 0;
		for (const subschema of schema.oneOf) {
			const branchIssues: JSONUtilityIssue[] = [];
			const branchState = validateSchema(value, subschema as JSONSchema, pointer, root, branchIssues, depth + 1);
			if (branchState === JSONUtilityState.Succeeded) {
				validCount += 1;
			}
		}
		if (validCount !== 1) {
			issues.push({
				code: 'oneOf',
				message: `The value matched ${validCount} schemas; exactly one is required.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
	}

	if (schema.not !== undefined) {
		const branchIssues: JSONUtilityIssue[] = [];
		const branchState = validateSchema(value, schema.not as JSONSchema, pointer, root, branchIssues, depth + 1);
		if (branchState === JSONUtilityState.Succeeded) {
			issues.push({
				code: 'not',
				message: 'The value matches a forbidden schema.',
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		} else if (branchState === JSONUtilityState.Unsupported) {
			merge(JSONUtilityState.Unsupported);
		}
	}

	if (isRecord(value)) {
		const properties = isRecord(schema.properties) ? schema.properties : undefined;
		if (Array.isArray(schema.required)) {
			for (const key of schema.required) {
				if (typeof key !== 'string') {
					continue;
				}
				if (!Object.hasOwn(value, key) || value[key] === undefined) {
					issues.push({
						code: 'required',
						message: `Required property ${key} is missing.`,
						pointer: `${pointer}/${escapeJSONPointerSegment(key)}`,
					});
					merge(JSONUtilityState.Invalid);
				}
			}
		}

		if (properties) {
			for (const [key, subschema] of Object.entries(properties)) {
				if (!Object.hasOwn(value, key)) {
					continue;
				}
				if (typeof subschema !== 'boolean' && !isRecord(subschema)) {
					continue;
				}
				merge(
					validateSchema(
						value[key],
						subschema as JSONSchema,
						`${pointer}/${escapeJSONPointerSegment(key)}`,
						root,
						issues,
						depth + 1
					)
				);
			}
		}

		if (schema.additionalProperties !== undefined) {
			const knownKeys = new Set(properties ? Object.keys(properties) : []);
			for (const key of Object.keys(value)) {
				if (knownKeys.has(key)) {
					continue;
				}
				const childPointer = `${pointer}/${escapeJSONPointerSegment(key)}`;
				if (schema.additionalProperties === false) {
					issues.push({
						code: 'additionalProperties',
						message: `Property ${key} is not allowed.`,
						pointer: childPointer,
					});
					merge(JSONUtilityState.Invalid);
				} else if (typeof schema.additionalProperties === 'boolean' || isRecord(schema.additionalProperties)) {
					merge(
						validateSchema(value[key], schema.additionalProperties as JSONSchema, childPointer, root, issues, depth + 1)
					);
				}
			}
		}

		if (typeof schema.minProperties === 'number' && Object.keys(value).length < schema.minProperties) {
			issues.push({
				code: 'minProperties',
				message: `Object requires at least ${schema.minProperties} properties.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.maxProperties === 'number' && Object.keys(value).length > schema.maxProperties) {
			issues.push({
				code: 'maxProperties',
				message: `Object allows at most ${schema.maxProperties} properties.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
	}

	if (Array.isArray(value)) {
		if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
			issues.push({
				code: 'minItems',
				message: `Array requires at least ${schema.minItems} items.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
			issues.push({
				code: 'maxItems',
				message: `Array allows at most ${schema.maxItems} items.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (schema.uniqueItems === true) {
			for (let index = 0; index < value.length; index += 1) {
				for (let other = index + 1; other < value.length; other += 1) {
					if (deepEqual(value[index], value[other])) {
						issues.push({
							code: 'uniqueItems',
							message: 'Array items must be unique.',
							pointer: `${pointer}/${index}`,
						});
						merge(JSONUtilityState.Invalid);
						index = value.length;
						break;
					}
				}
			}
		}

		if (Array.isArray(schema.items)) {
			schema.items.forEach((subschema, index) => {
				if (index >= value.length) {
					return;
				}
				if (typeof subschema !== 'boolean' && !isRecord(subschema)) {
					return;
				}
				merge(validateSchema(value[index], subschema as JSONSchema, `${pointer}/${index}`, root, issues, depth + 1));
			});
		} else if (typeof schema.items === 'boolean' || isRecord(schema.items)) {
			value.forEach((item, index) => {
				merge(validateSchema(item, schema.items as JSONSchema, `${pointer}/${index}`, root, issues, depth + 1));
			});
		}
	}

	if (typeof value === 'string') {
		if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
			issues.push({
				code: 'minLength',
				message: `String requires at least ${schema.minLength} characters.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
			issues.push({
				code: 'maxLength',
				message: `String allows at most ${schema.maxLength} characters.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.pattern === 'string') {
			try {
				if (!new RegExp(schema.pattern).test(value)) {
					issues.push({
						code: 'pattern',
						message: `String does not match pattern ${schema.pattern}.`,
						pointer,
					});
					merge(JSONUtilityState.Invalid);
				}
			} catch {
				issues.push({
					code: 'invalid-schema',
					message: `Pattern ${schema.pattern} is not a valid regular expression.`,
					pointer,
				});
				merge(JSONUtilityState.Invalid);
			}
		}
	}

	if (typeof value === 'number') {
		if (typeof schema.minimum === 'number' && value < schema.minimum) {
			issues.push({
				code: 'minimum',
				message: `Number must be at least ${schema.minimum}.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.maximum === 'number' && value > schema.maximum) {
			issues.push({
				code: 'maximum',
				message: `Number must be at most ${schema.maximum}.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
			issues.push({
				code: 'exclusiveMinimum',
				message: `Number must be greater than ${schema.exclusiveMinimum}.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
			issues.push({
				code: 'exclusiveMaximum',
				message: `Number must be less than ${schema.exclusiveMaximum}.`,
				pointer,
			});
			merge(JSONUtilityState.Invalid);
		}
		if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
			const quotient = value / schema.multipleOf;
			if (Math.abs(quotient - Math.round(quotient)) > Number.EPSILON * 10) {
				issues.push({
					code: 'multipleOf',
					message: `Number must be a multiple of ${schema.multipleOf}.`,
					pointer,
				});
				merge(JSONUtilityState.Invalid);
			}
		}
	}

	return state;
}

function applyPointerChangeAt(
	value: JSONValue,
	tokens: readonly string[],
	change: JSONPointerChange
): JSONUtilityResult<JSONValue> {
	if (tokens.length === 0) {
		if (change.kind === JSONPointerChangeKind.Set) {
			if (change.value === undefined) {
				return {
					state: JSONUtilityState.Invalid,
					issues: [{ code: 'missing-value', message: 'Set requires a value.' }],
				};
			}
			return {
				state: JSONUtilityState.Succeeded,
				value: cloneJSONValue(change.value),
				issues: [],
			};
		}

		return {
			state: JSONUtilityState.Invalid,
			issues: [{ code: 'root-remove', message: 'The JSON root cannot be removed.' }],
		};
	}

	const [token, ...rest] = tokens;
	let copy = cloneJSONValue(value);

	if (Array.isArray(copy)) {
		if (!/^\d+$/.test(token)) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [{ code: 'array-index', message: `Invalid array index ${token}.` }],
			};
		}
		const index = Number(token);
		if (rest.length === 0) {
			if (change.kind === JSONPointerChangeKind.Remove) {
				if (index < 0 || index >= copy.length) {
					return {
						state: JSONUtilityState.Invalid,
						issues: [{ code: 'array-index', message: `Array index ${index} is out of range.` }],
					};
				}
				copy.splice(index, 1);
				return { state: JSONUtilityState.Succeeded, value: copy, issues: [] };
			}
			if (change.value === undefined) {
				return {
					state: JSONUtilityState.Invalid,
					issues: [{ code: 'missing-value', message: 'Set requires a value.' }],
				};
			}
			if (index < 0 || index > copy.length) {
				return {
					state: JSONUtilityState.Invalid,
					issues: [{ code: 'array-index', message: `Array index ${index} is out of range.` }],
				};
			}
			copy[index] = cloneJSONValue(change.value);
			return { state: JSONUtilityState.Succeeded, value: copy, issues: [] };
		}
		if (index < 0 || index >= copy.length) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [{ code: 'array-index', message: `Array index ${index} does not exist.` }],
			};
		}
		const child = applyPointerChangeAt(copy[index], rest, change);
		if (child.state !== JSONUtilityState.Succeeded || child.value === undefined) {
			return child;
		}
		copy[index] = child.value;
		return { state: JSONUtilityState.Succeeded, value: copy, issues: [] };
	}

	if (isRecord(copy)) {
		if (rest.length === 0) {
			if (change.kind === JSONPointerChangeKind.Remove) {
				if (!Object.hasOwn(copy, token)) {
					return {
						state: JSONUtilityState.Invalid,
						issues: [{ code: 'missing-property', message: `Property ${token} does not exist.` }],
					};
				}
				copy = omitManyKeys(copy, [token]);

				return { state: JSONUtilityState.Succeeded, value: copy, issues: [] };
			}
			if (change.value === undefined) {
				return {
					state: JSONUtilityState.Invalid,
					issues: [{ code: 'missing-value', message: 'Set requires a value.' }],
				};
			}
			copy[token] = cloneJSONValue(change.value);
			return { state: JSONUtilityState.Succeeded, value: copy, issues: [] };
		}
		if (!Object.hasOwn(copy, token) || copy[token] === undefined) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [{ code: 'missing-property', message: `Property ${token} does not exist.` }],
			};
		}
		const child = applyPointerChangeAt(copy[token], rest, change);
		if (child.state !== JSONUtilityState.Succeeded || child.value === undefined) {
			return child;
		}
		copy[token] = child.value;
		return { state: JSONUtilityState.Succeeded, value: copy, issues: [] };
	}

	return {
		state: JSONUtilityState.Invalid,
		issues: [{ code: 'not-container', message: 'The pointer traverses a non-container value.' }],
	};
}

function parseIssue(error: unknown, text: string): JSONUtilityIssue {
	const message = error instanceof Error ? error.message : String(error);
	const issue: JSONUtilityIssue = {
		code: 'parse',
		message,
	};
	const positionMatch = /position (\d+)/.exec(message);
	if (!positionMatch) {
		return issue;
	}
	const position = Number(positionMatch[1]);
	const prefix = text.slice(0, position);
	const lines = prefix.split('\n');
	const col = (lines.at(-1)?.length ?? 0) + 1;
	const newIssue: JSONUtilityIssue = {
		code: issue.code,
		message: issue.message,
		line: lines.length,
		column: col,
	};
	return newIssue;
}

export const jsonUtilities: IJSONUtilities = {
	supportedDialects: [SchemaDialect.Draft7, SchemaDialect.Draft202012],

	parse(request) {
		if (request.maxCharacters !== undefined && request.text.length > request.maxCharacters) {
			return {
				state: JSONUtilityState.LimitExceeded,
				issues: [
					{
						code: 'maxCharacters',
						message: `JSON text exceeds ${request.maxCharacters} characters.`,
					},
				],
			};
		}
		try {
			const value = JSON.parse(request.text) as JSONValue;
			return {
				state: JSONUtilityState.Succeeded,
				value,
				issues: [],
			};
		} catch (error) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [parseIssue(error, request.text)],
			};
		}
	},

	parseUTF8(request) {
		if (request.maxBytes !== undefined && request.bytes.byteLength > request.maxBytes) {
			return {
				state: JSONUtilityState.LimitExceeded,
				issues: [
					{
						code: 'maxBytes',
						message: `UTF-8 JSON data exceeds ${request.maxBytes} bytes.`,
					},
				],
			};
		}
		let text: string;
		try {
			text = new TextDecoder('utf-8', { fatal: true }).decode(request.bytes);
		} catch (error) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [
					{
						code: 'utf8',
						message: error instanceof Error ? error.message : 'UTF-8 decoding failed.',
					},
				],
			};
		}

		return this.parse({ text });
	},

	stringify(request) {
		let text: string | undefined;
		try {
			text = JSON.stringify(request.value, null, request.indentation);
		} catch (error) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [
					{
						code: 'stringify',
						message: error instanceof Error ? error.message : 'JSON serialization failed.',
					},
				],
			};
		}
		if (text === undefined) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [{ code: 'stringify', message: 'The value has no JSON representation.' }],
			};
		}
		if (request.maxCharacters !== undefined && text.length > request.maxCharacters) {
			return {
				state: JSONUtilityState.LimitExceeded,
				issues: [
					{
						code: 'maxCharacters',
						message: `Serialized JSON exceeds ${request.maxCharacters} characters.`,
					},
				],
			};
		}

		return {
			state: JSONUtilityState.Succeeded,
			value: text,
			issues: [],
		};
	},

	validate(request) {
		const issues: JSONUtilityIssue[] = [];
		const state = validateSchema(request.value, request.schema, '', request.schema, issues, 0);
		const finalState = state === JSONUtilityState.Succeeded ? schemaStateFromIssues(issues) : state;

		return {
			state: finalState,
			value: finalState === JSONUtilityState.Succeeded ? request.value : undefined,
			issues,
		};
	},

	readPointer(request) {
		const value = jsonPointerValue(request.value, request.pointer);
		return value === undefined ? { found: false } : { found: true, value: value as JSONValue };
	},

	applyPointerChange(request) {
		const tokens = jsonPointerTokens(request.change.pointer);
		if (!tokens) {
			return {
				state: JSONUtilityState.Invalid,
				issues: [
					{
						code: 'invalid-pointer',
						message: `JSON pointer ${request.change.pointer} is invalid.`,
					},
				],
			};
		}

		return applyPointerChangeAt(request.value, tokens, request.change);
	},
};
