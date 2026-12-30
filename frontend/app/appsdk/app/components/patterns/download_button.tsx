import type { ButtonHTMLAttributes } from 'react';
import { useEffect, useRef, useState } from 'react';
import { LuDownload } from 'react-icons/lu';

import { attachmentAppAPI } from '@/appsdk/app/spec/appapi';

import type { FileExt, FileFilter } from '@/appsdk/contexts/spec/attachment';

type LanguageMap = Record<string, { extension: string; mimeType: string }>;

const ProgrammingLanguages: LanguageMap = {
	javascript: { extension: '.js', mimeType: 'text/javascript' },
	jsx: { extension: '.jsx', mimeType: 'text/javascript' },
	python: { extension: '.py', mimeType: 'text/x-python' },
	java: { extension: '.java', mimeType: 'text/x-java-source' },
	c: { extension: '.c', mimeType: 'text/x-c' },
	cpp: { extension: '.cpp', mimeType: 'text/x-c++' },
	csharp: { extension: '.cs', mimeType: 'text/x-csharp' },
	ruby: { extension: '.rb', mimeType: 'text/x-ruby' },
	php: { extension: '.php', mimeType: 'application/php' },
	swift: { extension: '.swift', mimeType: 'text/x-swift' },
	'objective-c': { extension: '.m', mimeType: 'text/x-objectivec' },
	kotlin: { extension: '.kt', mimeType: 'text/x-kotlin' },
	typescript: { extension: '.ts', mimeType: 'application/typescript' },
	tsx: { extension: '.tsx', mimeType: 'application/typescript' },
	go: { extension: '.go', mimeType: 'text/x-go' },
	perl: { extension: '.pl', mimeType: 'text/x-perl' },
	rust: { extension: '.rs', mimeType: 'text/x-rustsrc' },
	scala: { extension: '.scala', mimeType: 'text/x-scala' },
	haskell: { extension: '.hs', mimeType: 'text/x-haskell' },
	lua: { extension: '.lua', mimeType: 'text/x-lua' },
	shell: { extension: '.sh', mimeType: 'application/x-sh' },
	bash: { extension: '.sh', mimeType: 'text/x-bash' },
	sql: { extension: '.sql', mimeType: 'application/sql' },
	html: { extension: '.html', mimeType: 'text/html' },
	css: { extension: '.css', mimeType: 'text/css' },
	json: { extension: '.json', mimeType: 'application/json' },
	toml: { extension: '.toml', mimeType: 'application/toml' },
	yaml: { extension: '.yaml', mimeType: 'application/yaml' },
	dart: { extension: '.dart', mimeType: 'application/dart' },
};

// Determine the file extension from the MIME type
const MimeTypeMap: Record<string, string> = {
	'image/png': '.png',
	'image/jpeg': '.jpg',
	'image/gif': '.gif',
	'application/pdf': '.pdf',
	// Add more MIME types and extensions as needed
};

function Base64EncodeUTF8(str: string): string {
	// 1. Turn the JS string into a Uint8Array of UTF-8 bytes
	const utf8Bytes = new TextEncoder().encode(str);

	// 2. Convert those bytes to a "binary" string that btoa understands
	let binaryString = '';
	for (let i = 0; i < utf8Bytes.length; i++) {
		binaryString += String.fromCodePoint(utf8Bytes[i]);
	}

	// 3. btoa() on that binary string
	return btoa(binaryString);
}

function GenerateRandomString(length: number, lowercase = false): string {
	const chars = 'ABCDEFGHJKLMNPQRSTUVWXY3456789'; // Exclude similar characters
	let result = '';
	for (let i = 0; i < length; i++) {
		result += chars.charAt(Math.floor(Math.random() * chars.length));
	}
	return lowercase ? result.toLowerCase() : result;
}

export interface DownloadButtonValue {
	content: string | Blob;
	fileName?: string;
	extension?: string;
	filterDisplayName?: string;
}

type DownloadButtonContent = string | Blob | DownloadButtonValue | null | undefined;

interface DownloadButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	language?: string;
	valueFetcher: () => Promise<DownloadButtonContent>;
	size: number;
	fileprefix?: string;
	isBinary?: boolean;
	label?: string;
	downloadingLabel?: string;
	onDownloaded?: () => void;
	onDownloadError?: (error: unknown) => void;
}

function normalizeExtension(extension?: string) {
	return extension?.replace(/^\./, '') ?? '';
}

function getFileNameExtension(fileName?: string) {
	const match = fileName?.match(/\.([^.]+)$/);
	return match?.[1] ?? '';
}

function isDownloadButtonValue(value: string | Blob | DownloadButtonValue): value is DownloadButtonValue {
	return typeof value === 'object' && value !== null && 'content' in value;
}

export function DownloadButton({
	language = '',
	valueFetcher,
	size,
	fileprefix = 'file',
	isBinary = false,
	label,
	downloadingLabel = 'Downloading',
	onDownloaded,
	onDownloadError,
	children,
	disabled = false,
	onClick,
	'aria-label': ariaLabel,
	title,
	...buttonProps
}: DownloadButtonProps) {
	const [downloading, setDownloading] = useState(false);
	const downloadInFlightRef = useRef(false);
	const mountedRef = useRef(true);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	const downloadAsFile = async () => {
		if (disabled || downloadInFlightRef.current) {
			return;
		}

		downloadInFlightRef.current = true;
		setDownloading(true);
		try {
			const fetchedValue = await valueFetcher();
			if (fetchedValue === null || fetchedValue === undefined) {
				return;
			}

			const download = isDownloadButtonValue(fetchedValue) ? fetchedValue : { content: fetchedValue };
			const content = download.content;
			let contentBase64: string;
			let fileExtension: string;
			fileExtension = normalizeExtension(download.extension) || getFileNameExtension(download.fileName);

			if (isBinary && content instanceof Blob) {
				const mimeType = content.type || 'application/octet-stream';
				contentBase64 = await new Promise<string>((resolve, reject) => {
					const reader = new FileReader();
					reader.onloadend = () => {
						const dataUrl = reader.result;
						if (typeof dataUrl !== 'string') {
							reject(new TypeError('Binary content could not be encoded.'));
							return;
						}

						const base64Data = dataUrl.split(',')[1];
						if (base64Data === null || base64Data === undefined) {
							reject(new TypeError('Binary content could not be encoded.'));
							return;
						}
						resolve(base64Data);
					};
					reader.onerror = reject;
					reader.readAsDataURL(content);
				});
				if (!fileExtension) {
					fileExtension = normalizeExtension(MimeTypeMap[mimeType]);
				}
			} else if (typeof content === 'string') {
				const languageKey = language.toLowerCase();
				const langInfo =
					languageKey in ProgrammingLanguages
						? ProgrammingLanguages[languageKey]
						: {
								extension: '.txt',
								mimeType: 'text/plain',
							};
				if (!fileExtension) {
					fileExtension = normalizeExtension(langInfo.extension);
				}
				contentBase64 = Base64EncodeUTF8(content);
			} else {
				throw new TypeError('Unsupported content type for download');
			}

			const extensionSuffix = fileExtension ? `.${fileExtension}` : '';
			const suggestedFileName = download.fileName || `${fileprefix}-${GenerateRandomString(3, true)}${extensionSuffix}`;
			const additionalFilters: FileFilter[] = fileExtension
				? [
						{
							DisplayName: `${download.filterDisplayName ?? 'Files'} (*.${fileExtension})`,
							Extensions: [fileExtension] as FileExt[],
						},
					]
				: [];

			await attachmentAppAPI.saveFile(suggestedFileName, contentBase64, additionalFilters);
			if (mountedRef.current) {
				onDownloaded?.();
			}
		} catch (error: unknown) {
			console.error('Download failed:', error);
			if (mountedRef.current) {
				onDownloadError?.(error);
			}
		} finally {
			downloadInFlightRef.current = false;
			if (mountedRef.current) {
				setDownloading(false);
			}
		}
	};

	const buttonLabel = downloading ? downloadingLabel : label;

	return (
		<button
			{...buttonProps}
			type="button"
			aria-label={ariaLabel ?? buttonLabel ?? 'Download'}
			title={title ?? buttonLabel ?? 'Download'}
			disabled={disabled || downloading}
			onClick={event => {
				// Download is this button's action, not a cancelable browser default.
				void downloadAsFile();
				onClick?.(event);
			}}
		>
			{downloading ? (
				<span className="loading loading-spinner loading-xs" aria-hidden="true" />
			) : (
				<LuDownload size={size} aria-hidden="true" />
			)}
			{children ?? (label ? <span>{buttonLabel}</span> : null)}
		</button>
	);
}
