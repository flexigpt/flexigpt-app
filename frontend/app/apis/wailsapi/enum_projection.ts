import { enumFromWails } from '@/apis/wailsapi/transport';

type EnumValues = Readonly<Record<string, string>>;

interface EnumFieldSchema {
	kind: 'enum';
	values: EnumValues;
	optional: boolean;
	allowZero: boolean;
}

interface ObjectSchema {
	kind: 'object';
	fields: Readonly<Record<string, WailsEnumSchema>>;
}

interface ArraySchema {
	kind: 'array';
	item: WailsEnumSchema;
}

interface MapSchema {
	kind: 'map';
	value: WailsEnumSchema;
}

export type WailsEnumSchema = EnumFieldSchema | ObjectSchema | ArraySchema | MapSchema;

export function enumField<T extends string>(values: Readonly<Record<string, T>>): WailsEnumSchema {
	return {
		kind: 'enum',
		values,
		optional: false,
		allowZero: false,
	};
}

export function optionalEnumField<T extends string>(values: Readonly<Record<string, T>>): WailsEnumSchema {
	return {
		kind: 'enum',
		values,
		optional: true,
		allowZero: false,
	};
}

/**
 * Some frontend contracts intentionally permit the Go zero string as an
 * application value. This is limited to fields whose frontend type explicitly
 * includes `''`.
 */
export function optionalEnumOrZeroField<T extends string>(values: Readonly<Record<string, T>>): WailsEnumSchema {
	return {
		kind: 'enum',
		values,
		optional: true,
		allowZero: true,
	};
}

export function objectField(fields: Readonly<Record<string, WailsEnumSchema>>): WailsEnumSchema {
	return {
		kind: 'object',
		fields,
	};
}

export function arrayField(item: WailsEnumSchema): WailsEnumSchema {
	return {
		kind: 'array',
		item,
	};
}

function record(value: unknown): Record<string, unknown> | undefined {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}

	return value as Record<string, unknown>;
}

function project(value: unknown, schema: WailsEnumSchema, field: string): unknown {
	switch (schema.kind) {
		case 'enum':
			if (schema.optional && (value === null || value === undefined)) {
				return value;
			}

			if (schema.allowZero && value === '') {
				return value;
			}

			return enumFromWails(value, schema.values, field);

		case 'array':
			if (!Array.isArray(value)) {
				return value;
			}

			value.forEach((item, index) => {
				value[index] = project(item, schema.item, `${field}[${index}]`);
			});
			return value;

		case 'map': {
			const values = record(value);
			if (!values) {
				return value;
			}

			for (const [key, item] of Object.entries(values)) {
				values[key] = project(item, schema.value, `${field}.${key}`);
			}

			return values;
		}

		case 'object': {
			const object = record(value);
			if (!object) {
				return value;
			}

			for (const [key, child] of Object.entries(schema.fields)) {
				const hasKey = Object.hasOwn(object, key);

				if (!hasKey && child.kind !== 'enum') {
					continue;
				}

				if (!hasKey && child.kind === 'enum' && child.optional) {
					continue;
				}

				object[key] = project(object[key], child, `${field}.${key}`);
			}

			return object;
		}
	}
}

/**
 * Projects only declared enum leaves. It does not clone, normalize, or
 * otherwise project ordinary Wails objects, arrays, optional values, or JSON.
 */
export function projectWailsEnumSchema(value: unknown, schema: WailsEnumSchema, field: string): void {
	void project(value, schema, field);
}
