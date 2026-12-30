import { LuExternalLink, LuFile, LuImage } from 'react-icons/lu';

import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { DownloadButton } from '@/appsdk/app/components/patterns/download_button';

import type { MessageMediaItem } from '@/chats/messages/message_media_utils';
import { safeExternalMediaURL } from '@/chats/messages/message_media_utils';

function safeFilePrefix(value: string, fallback: string): string {
	const baseName = value
		.trim()
		.split(/[\\/]/)
		.at(-1)
		?.replace(/\.[^.]+$/u, '')
		.trim();

	return baseName || fallback;
}

function normalizedBase64(value: string): string {
	const trimmed = value.trim();
	if (!trimmed.startsWith('data:')) {
		return trimmed.replaceAll(/\s+/g, '');
	}

	const comma = trimmed.indexOf(',');
	return comma >= 0 ? trimmed.slice(comma + 1).replaceAll(/\s+/g, '') : '';
}

function base64Blob(value: string, mimeType: string): Blob {
	const raw = normalizedBase64(value);
	const binary = atob(raw);
	const bytes = new Uint8Array(binary.length);

	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}

	return new Blob([bytes], {
		type: mimeType || 'application/octet-stream',
	});
}

function imageSource(item: MessageMediaItem): string | undefined {
	const externalURL = safeExternalMediaURL(item.url);
	if (externalURL) {
		return externalURL;
	}

	if (!item.base64Data) {
		return undefined;
	}

	const data = item.base64Data.trim();
	if (data.startsWith('data:')) {
		return data;
	}

	return `data:${item.mimeType || 'image/png'};base64,${normalizedBase64(data)}`;
}

function OpenExternalMediaButton({ url }: { url: string }) {
	return (
		<button
			type="button"
			className="btn btn-ghost btn-xs rounded-lg"
			onClick={() => {
				void hostAppAPI.openExternalURL(url);
			}}
			title="Open generated media"
			aria-label="Open generated media"
		>
			<LuExternalLink size={13} />
			Open
		</button>
	);
}

function DownloadGeneratedMediaButton({ item }: { item: MessageMediaItem }) {
	if (!item.base64Data) {
		return null;
	}

	return (
		<DownloadButton
			language=""
			isBinary
			size={13}
			fileprefix={safeFilePrefix(item.label, item.kind === 'image' ? 'generated-image' : 'generated-file')}
			valueFetcher={async () => base64Blob(item.base64Data ?? '', item.mimeType)}
			className="btn btn-ghost btn-xs rounded-lg"
			aria-label={`Download ${item.label}`}
			title={`Download ${item.label}`}
		/>
	);
}

export function MessageMediaContent({ items }: { items: MessageMediaItem[] }) {
	if (items.length === 0) {
		return null;
	}

	return (
		<section className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2" data-message-media aria-label="Images and files">
			{items.map(item => {
				if (item.kind === 'image') {
					const source = imageSource(item);
					if (!source) {
						return null;
					}

					return (
						<div key={item.key} className="border-base-300 bg-base-200 overflow-hidden rounded-xl border">
							<img src={source} alt={item.label} className="max-h-96 w-full object-contain" loading="lazy" />
							<div className="flex min-w-0 items-center gap-2 px-2 py-1">
								<LuImage size={13} className="shrink-0" />
								<span className="min-w-0 flex-1 truncate text-xs">{item.label}</span>
								{item.url ? <OpenExternalMediaButton url={item.url} /> : null}
								<DownloadGeneratedMediaButton item={item} />
							</div>
						</div>
					);
				}

				return (
					<div
						key={item.key}
						className="border-base-300 bg-base-200 flex min-w-0 items-center gap-2 rounded-xl border p-2"
					>
						<LuFile size={16} className="shrink-0" />
						<div className="min-w-0 flex-1">
							<div className="truncate text-xs font-medium">{item.label}</div>
							<div className="text-base-content/60 truncate text-[10px]">{item.mimeType}</div>
						</div>
						{item.url ? <OpenExternalMediaButton url={item.url} /> : null}
						<DownloadGeneratedMediaButton item={item} />
					</div>
				);
			})}
		</section>
	);
}
