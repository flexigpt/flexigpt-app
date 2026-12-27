import type { OutputUnion } from '@/appsdk/models/spec/inference';
import { ContentItemKind, OutputKind } from '@/appsdk/models/spec/inference';

export interface MessageMediaItem {
	key: string;
	kind: 'image' | 'file';
	label: string;
	mimeType: string;
	url?: string;
	base64Data?: string;
}

interface ContentItemLike {
	kind: string;
	imageItem?: {
		imageName?: string;
		imageMIME?: string;
		imageURL?: string;
		imageData?: string;
	};
	fileItem?: {
		fileName?: string;
		fileMIME?: string;
		fileURL?: string;
		fileData?: string;
	};
}

export function safeExternalMediaURL(value: string | undefined): string | undefined {
	const raw = value?.trim();
	if (!raw) {
		return undefined;
	}

	try {
		const parsed = new URL(raw);
		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
			return undefined;
		}
		return parsed.href;
	} catch {
		return undefined;
	}
}

function mediaItemFromContent(item: ContentItemLike, key: string): MessageMediaItem | undefined {
	if (item.kind === (ContentItemKind.Image as string) || item.kind === 'image') {
		const image = item.imageItem;
		const url = safeExternalMediaURL(image?.imageURL);
		const base64Data = image?.imageData?.trim();

		if (!url && !base64Data) {
			return undefined;
		}

		return {
			key,
			kind: 'image',
			label: image?.imageName?.trim() || 'Generated image',
			mimeType: image?.imageMIME?.trim() || 'image/png',
			url,
			base64Data,
		};
	}

	if (item.kind === (ContentItemKind.File as string) || item.kind === 'file') {
		const file = item.fileItem;
		const url = safeExternalMediaURL(file?.fileURL);
		const base64Data = file?.fileData?.trim();

		if (!url && !base64Data) {
			return undefined;
		}

		return {
			key,
			kind: 'file',
			label: file?.fileName?.trim() || 'Generated file',
			mimeType: file?.fileMIME?.trim() || 'application/octet-stream',
			url,
			base64Data,
		};
	}

	return undefined;
}

export function mediaItemsFromOutputUnions(outputs: OutputUnion[] | undefined): MessageMediaItem[] {
	const items: MessageMediaItem[] = [];

	for (const [outputIndex, output] of (outputs ?? []).entries()) {
		if (output.kind !== OutputKind.OutputMessage || !output.outputMessage?.contents) {
			continue;
		}

		for (const [contentIndex, content] of output.outputMessage.contents.entries()) {
			const media = mediaItemFromContent(content, `model-output:${outputIndex}:${contentIndex}`);
			if (media) {
				items.push(media);
			}
		}
	}

	return items;
}

export function mediaItemsFromToolOutputItems(
	items: ContentItemLike[] | undefined,
	keyPrefix = 'tool-output'
): MessageMediaItem[] {
	const media: MessageMediaItem[] = [];

	for (const [index, item] of (items ?? []).entries()) {
		const value = mediaItemFromContent(item, `${keyPrefix}:${index}`);
		if (value) {
			media.push(value);
		}
	}

	return media;
}
