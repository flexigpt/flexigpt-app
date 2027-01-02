import type { ToolOutputFile, ToolOutputImage, ToolOutputText, ToolOutputUnion } from '@/appsdk/tools/spec/tool_output';
import { ToolOutputImageDetail, ToolOutputKind } from '@/appsdk/tools/spec/tool_output';

import { enumFromWails } from '@/apis/apiutils/transport';

type Raw = Record<string, unknown>;

function objectFromWails(value: unknown, field: string): Raw {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		throw new TypeError(`Invalid ${field}: expected an object.`);
	}

	return value as Raw;
}

function stringFromWails(value: unknown, field: string): string {
	if (typeof value !== 'string') {
		throw new TypeError(`Invalid ${field}: expected a string.`);
	}

	return value;
}

function textOutputFromWails(value: unknown, field: string): ToolOutputText {
	const output = objectFromWails(value, field);

	return {
		text: stringFromWails(output.text, `${field}.text`),
	};
}

function imageOutputFromWails(value: unknown, field: string): ToolOutputImage {
	const output = objectFromWails(value, field);

	return {
		detail: enumFromWails(output.detail, ToolOutputImageDetail, `${field}.detail`),
		imageName: stringFromWails(output.imageName, `${field}.imageName`),
		imageMIME: stringFromWails(output.imageMIME, `${field}.imageMIME`),
		imageData: stringFromWails(output.imageData, `${field}.imageData`),
	};
}

function fileOutputFromWails(value: unknown, field: string): ToolOutputFile {
	const output = objectFromWails(value, field);

	return {
		fileName: stringFromWails(output.fileName, `${field}.fileName`),
		fileMIME: stringFromWails(output.fileMIME, `${field}.fileMIME`),
		fileData: stringFromWails(output.fileData, `${field}.fileData`),
	};
}

/**
 * Converts one generated Wails `spec.ToolOutputUnion` value into the
 * application contract. It rejects Go enum zero values and malformed payloads.
 */
function toolOutputUnionFromWails(value: unknown, field: string): ToolOutputUnion {
	const output = objectFromWails(value, field);
	const kind = enumFromWails(output.kind, ToolOutputKind, `${field}.kind`);

	switch (kind) {
		case ToolOutputKind.None:
			return { kind };

		case ToolOutputKind.Text:
			return {
				kind,
				textItem: textOutputFromWails(output.textItem, `${field}.textItem`),
			};

		case ToolOutputKind.Image:
			return {
				kind,
				imageItem: imageOutputFromWails(output.imageItem, `${field}.imageItem`),
			};

		case ToolOutputKind.File:
			return {
				kind,
				fileItem: fileOutputFromWails(output.fileItem, `${field}.fileItem`),
			};

		default:
			throw new Error(`Invalid ${field}.kind: ${String(kind)}`);
	}
}

/**
 * Converts a backend tool-output list. A Go nil slice is represented by Wails
 * as null and is equivalent to an empty output list.
 */
export function toolOutputUnionListFromWails(value: unknown, field: string): ToolOutputUnion[] {
	if (value === null) {
		return [];
	}

	if (!Array.isArray(value)) {
		throw new TypeError(`Invalid ${field}: expected a tool output list.`);
	}

	return value.map((item, index) => {
		return toolOutputUnionFromWails(item, `${field}[${index}]`);
	});
}
