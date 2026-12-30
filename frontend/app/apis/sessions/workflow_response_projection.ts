import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';

import {
	AttachmentContentBlockKind,
	AttachmentContentBlockMode,
	AttachmentKind,
} from '@/appsdk/contexts/spec/attachment';

import type { MCPReadResourceResponseBody } from '@/appsdk/mcps/spec/mcp';
import { MCPContentType } from '@/appsdk/mcps/spec/mcp';

import type { SessionAttachmentContentReadResult } from '@/appsdk/sessions/spec/session_attachment';
import type { WorkflowResponseAppToolResult } from '@/appsdk/sessions/spec/workflow';

import { enumFromWails, fromWails, goBytesFromWails } from '@/apis/apiutils/transport';

function requireRecord(value: unknown, operation: string): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new Error(`${operation} returned an invalid object.`);
	}
	return value as Record<string, unknown>;
}

function projectMCPContents(parent: Record<string, unknown>, key: 'content' | 'contents', operation: string): void {
	const value = parent[key];
	if (value === null || value === undefined) {
		parent[key] = [];
		return;
	}
	if (!Array.isArray(value)) {
		throw new TypeError(`${operation}.${key} is not an array.`);
	}

	value.forEach((rawItem, index) => {
		const itemOperation = `${operation}.${key}[${index}]`;
		const item = requireRecord(rawItem, itemOperation);
		item.type = enumFromWails(item.type, MCPContentType, `${itemOperation}.type`);

		if (item.data === null) {
			delete item.data;
		} else if (item.data !== undefined) {
			item.data = goBytesFromWails(item.data, `${itemOperation}.data`);
		}

		if (item.resource === null) {
			delete item.resource;
		} else if (item.resource !== undefined) {
			const resource = requireRecord(item.resource, `${itemOperation}.resource`);
			if (resource.blob === null) {
				delete resource.blob;
			} else if (resource.blob !== undefined) {
				resource.blob = goBytesFromWails(resource.blob, `${itemOperation}.resource.blob`);
			}
		}
	});
}

export function workflowResponseAppToolResultFromWails(
	value: unknown,
	operation: string
): WorkflowResponseAppToolResult {
	const result = requireRecord(value, operation);
	projectMCPContents(result, 'content', operation);
	return fromWails<WorkflowResponseAppToolResult>(result);
}

export function workflowResponseAppResourceFromWails(value: unknown, operation: string): MCPReadResourceResponseBody {
	const result = requireRecord(value, operation);
	projectMCPContents(result, 'contents', operation);
	return fromWails<MCPReadResourceResponseBody>(result);
}

export function sessionAttachmentContentFromWails(
	value: unknown,
	operation: string
): SessionAttachmentContentReadResult {
	const result = requireRecord(value, operation);
	const handle = requireRecord(result.handle, `${operation}.handle`);
	let content = requireRecord(result.content, `${operation}.content`);

	handle.mode = enumFromWails(handle.mode, AttachmentContentBlockMode, `${operation}.handle.mode`);
	if (handle.kind === null) {
		delete handle.kind;
	} else if (handle.kind !== undefined) {
		handle.kind = enumFromWails(handle.kind, AttachmentKind, `${operation}.handle.kind`);
	}
	content.kind = enumFromWails(content.kind, AttachmentContentBlockKind, `${operation}.content.kind`);

	for (const key of ['text', 'mimeType', 'fileName', 'filePath', 'base64Data', 'url']) {
		if (content[key] === null) {
			content = omitManyKeys(content, [key]);
		}
	}
	result.content = content;

	return fromWails<SessionAttachmentContentReadResult>(result);
}
