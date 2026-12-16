export type JSONPrimitive = string | number | boolean | null;

export type JSONRawString = string;

export interface JSONObject {
	[key: string]: JSONValue | undefined;
}

export type JSONValue = JSONPrimitive | JSONObject | JSONValue[];

/**
 * A JSON Schema document can be a boolean schema or a JSON object.
 * Domain contracts use this shared type instead of local schema replicas.
 */
export type JSONSchema = boolean | JSONObject;
