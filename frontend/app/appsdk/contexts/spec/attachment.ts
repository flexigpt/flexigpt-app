export const MAX_SINGLE_ATTACHMENT_BYTES = 32 * 1024 * 1024; // 16 MiB

// At most this many files from a directory are actively sent with a message.
export const MAX_FILES_PER_DIRECTORY = 1028;

// Ask the backend for a larger candidate set so the user can filter it before
// deciding which files should occupy the active attachment limit.
export const MAX_DIRECTORY_FILES_TO_SCAN = 4096;

// AttachmentKind enumerates contextual attachment categories that can be
// associated with messages sent to the inference layer.
export enum AttachmentKind {
	file = 'file',
	image = 'image',
	url = 'url',

	docIndex = 'docIndex',
	pr = 'pr',
	commit = 'commit',
}

export enum FileExt {
	ExtTxt = '.txt',
	ExtMd = '.md',
	ExtMarkdown = '.markdown',
	ExtMdx = '.mdx',
	ExtLog = '.log',
	ExtJSON = '.json',
	ExtYAML = '.yaml',
	ExtYML = '.yml',
	ExtTOML = '.toml',
	ExtJS = '.js',
	ExtTS = '.ts',
	ExtTSX = '.tsx',
	ExtJSX = '.jsx',
	ExtPY = '.py',
	ExtGO = '.go',
	ExtRS = '.rs',
	ExtJAVA = '.java',
	ExtC = '.c',
	ExtCPP = '.cpp',
	ExtH = '.h',
	ExtHPP = '.hpp',
	ExtCS = '.cs',
	ExtRB = '.rb',
	ExtPHP = '.php',
	ExtHTML = '.html',
	ExtHTM = '.htm',
	ExtCSS = '.css',
	ExtSCSS = '.scss',
	ExtLESS = '.less',
	ExtSQL = '.sql',
	ExtMod = '.mod',
	ExtSum = '.sum',
	ExtJSONL = '.jsonl',
	ExtShell = '.sh',
	ExtSWIFT = '.swift',
	ExtM = '.m',
	ExtKT = '.kt',
	ExtPL = '.pl',
	ExtSCALA = '.scala',
	ExtHS = '.hs',
	ExtLUA = '.lua',
	ExtDART = '.dart',
	ExtCmake = '.cmake',
	ExtBazel = '.bazel',
	ExtJPG = '.jpg',
	ExtJPEG = '.jpeg',
	ExtPNG = '.png',
	ExtGIF = '.gif',
	ExtWEBP = '.webp',
	ExtBMP = '.bmp',
	ExtSVG = '.svg',
	ExtPDF = '.pdf',
	ExtDOC = '.doc',
	ExtDOCX = '.docx',
	ExtPPT = '.ppt',
	ExtPPTX = '.pptx',
	ExtXLS = '.xls',
	ExtXLSX = '.xlsx',
	ExtODT = '.odt',
	ExtODS = '.ods',
}

export enum MIMEType {
	MIMEApplicationOctetStream = 'application/octet-stream',
	MIMETextPlain = 'text/plain; charset=utf-8',
	MIMETextMarkdown = 'text/markdown; charset=utf-8',
	MIMETextHTML = 'text/html; charset=utf-8',
	MIMETextCSS = 'text/css; charset=utf-8',
	MIMEApplicationJSON = 'application/json',
	MIMEApplicationYAML = 'application/x-yaml',
	MIMEApplicationTOML = 'application/toml',
	MIMEApplicationSQL = 'application/sql',
	MIMEApplicationJS = 'application/javascript',
	MIMEImageJPEG = 'image/jpeg',
	MIMEImagePNG = 'image/png',
	MIMEImageGIF = 'image/gif',
	MIMEImageWEBP = 'image/webp',
	MIMEImageBMP = 'image/bmp',
	MIMEImageSVG = 'image/svg+xml',
	MIMEApplicationPDF = 'application/pdf',
	MIMEApplicationMSWord = 'application/msword',
	MIMEApplicationMSPowerPt = 'application/vnd.ms-powerpoint',
	MIMEApplicationMSExcel = 'application/vnd.ms-excel',
	MIMEApplicationOpenXMLDoc = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	MIMEApplicationOpenXMLPPT = 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	MIMEApplicationOpenXMLXLS = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	MIMEApplicationODT = 'application/vnd.oasis.opendocument.text',
	MIMEApplicationODS = 'application/vnd.oasis.opendocument.spreadsheet',
}

export enum AttachmentContentBlockMode {
	text = 'text',
	file = 'file',
	image = 'image',

	page = 'page',
	textlink = 'textlink',
	imageurl = 'imageurl',
	fileurl = 'fileurl',

	notReadable = 'not-readable',

	prDiff = 'pr-diff',
	prPage = 'pr-page',
	commitDiff = 'commit-diff',
	commitPage = 'commit-page',
}

// Mapping from mode value → user-facing label (for the mode dropdown/badge).
export const ATTACHMENT_MODE_LABELS: Record<AttachmentContentBlockMode, string> = {
	[AttachmentContentBlockMode.text]: 'Text',
	[AttachmentContentBlockMode.file]: 'File',
	[AttachmentContentBlockMode.image]: 'Image',
	[AttachmentContentBlockMode.page]: 'Page content',
	[AttachmentContentBlockMode.textlink]: 'Link as text',
	[AttachmentContentBlockMode.imageurl]: 'Image as URL',
	[AttachmentContentBlockMode.fileurl]: 'File as URL',
	[AttachmentContentBlockMode.notReadable]: 'Not readable',
	[AttachmentContentBlockMode.prDiff]: 'PR diff only',
	[AttachmentContentBlockMode.prPage]: 'PR page',
	[AttachmentContentBlockMode.commitDiff]: 'Diff only',
	[AttachmentContentBlockMode.commitPage]: 'Commit page',
};

export const ATTACHMENT_MODE_DESC: Record<AttachmentContentBlockMode, string> = {
	[AttachmentContentBlockMode.text]: 'Inline text extracted into the message.',
	[AttachmentContentBlockMode.file]: 'Send the file as a binary attachment (requires API support).',
	[AttachmentContentBlockMode.image]: 'Send the image as a binary attachment (requires API support).',
	[AttachmentContentBlockMode.page]: 'Text content extracted from the HTML page.',
	[AttachmentContentBlockMode.textlink]: 'Only send the link as text; do not fetch or parse content.',
	[AttachmentContentBlockMode.imageurl]: 'Send the link as Image URL attachment; do not fetch or parse content.',
	[AttachmentContentBlockMode.fileurl]: 'Send the link as File URL attachment; do not fetch or parse content.',
	[AttachmentContentBlockMode.notReadable]: 'This file could not be read.',
	[AttachmentContentBlockMode.prDiff]: 'Only the pull request diff is sent.',
	[AttachmentContentBlockMode.prPage]: 'Send the pull request page content.',
	[AttachmentContentBlockMode.commitDiff]: 'Only the commit diff is sent.',
	[AttachmentContentBlockMode.commitPage]: 'Send the commit page content.',
};

interface AttachmentFileRef {
	path: string;
	name: string;
	exists: boolean;
	isDir: boolean;
	size?: number;
	origPath: string;
	origSize: number;

	modTime?: string;
	origModTime: string;
}

interface AttachmentImageRef {
	path: string;
	name: string;
	exists: boolean;
	isDir: boolean;
	size?: number;
	width?: number;
	height?: number;
	format?: string;
	mimeType?: MIMEType;
	origPath: string;
	origSize: number;

	modTime?: string;
	origModTime: string;
}

interface AttachmentURLRef {
	url: string;
	normalized?: string;
	origNormalized: string;
}

interface AttachmentGenericRef {
	handle: string;
	origHandle: string;
}

export enum AttachmentContentBlockKind {
	text = 'text',
	image = 'image',
	file = 'file',
}

/**
 * ContentBlock represents a provider-agnostic chunk of content derived from
 * an Attachment. Providers adapt it into their own message or part formats.
 */
export interface ContentBlock {
	kind: AttachmentContentBlockKind;
	text?: string;

	mimeType?: string;
	fileName?: string;
	filePath?: string;
	base64Data?: string;
	url?: string;
}

// Attachment references contextual artifacts (files, images, doc handles, etc.).
export interface Attachment {
	kind: AttachmentKind;
	label: string;

	mode?: AttachmentContentBlockMode;
	availableContentBlockModes?: AttachmentContentBlockMode[];

	fileRef?: AttachmentFileRef;
	imageRef?: AttachmentImageRef;
	urlRef?: AttachmentURLRef;
	genericRef?: AttachmentGenericRef;

	contentBlock?: ContentBlock;
}

/**
 * Application-local presentation state for an attachment draft.
 *
 * Durable Session messages use AttachmentHandle or AttachmentReference.
 * This type must never be treated as a durable Session payload.
 */
export interface AttachmentDraftItem extends Attachment {
	mode: AttachmentContentBlockMode;
	availableContentBlockModes: AttachmentContentBlockMode[];
	isError?: boolean;
	errorReason?: AttachmentErrorReason;
}

type AttachmentID = string;
type AttachmentSnapshotID = string;

/**
 * Durable attachment reference identity captured during Session admission.
 */
export enum AttachmentReferenceKind {
	File = 'file',
	Image = 'image',
	URL = 'url',
	Generic = 'generic',
}

/**
 * AttachmentHandle is the durable attachment value stored with messages.
 *
 * It contains no file content, URL-fetched bytes, or native resource.
 * Path, OrigPath, Name, and URL are immutable snapshot presentation facts.
 * Runtime materialization always uses AttachmentID and SnapshotID, never
 * these presentation values, to read attachment content.
 */
export interface AttachmentHandle {
	attachmentID: AttachmentID;
	snapshotID: AttachmentSnapshotID;
	label?: string;
	path?: string;
	origPath?: string;
	name?: string;
	url?: string;
	mode: AttachmentContentBlockMode;
	kind?: AttachmentKind;
	digest?: string;
}

interface LocalAttachmentReference {
	path?: string;
	originalPath?: string;
	name?: string;
	exists: boolean;
	isDirectory?: boolean;
	size?: number;
	originalSize?: number;
	modifiedAt?: string;
	originalModifiedAt?: string;
	mimeType?: string;
	width?: number;
	height?: number;
	format?: string;
}

interface URLAttachmentReference {
	url: string;
	normalized?: string;
	original?: string;
}

interface GenericAttachmentReference {
	handle: string;
	originalHandle?: string;
}

/**
 * Durable Attachment-domain reference accepted by Session command admission.
 */
export interface AttachmentReference {
	handle?: AttachmentHandle;
	kind: AttachmentReferenceKind;
	label?: string;
	mode?: string;
	availableModes?: string[];
	file?: LocalAttachmentReference;
	image?: LocalAttachmentReference;
	url?: URLAttachmentReference;
	generic?: GenericAttachmentReference;
}

export interface FileFilter {
	DisplayName: string;
	Extensions: FileExt[];
}

export interface DirectoryOverflowInfo {
	dirPath: string;
	relativePath: string;
	fileCount: number;
	partial: boolean;
}

export interface DirectoryAttachmentsResult {
	dirPath: string;
	attachments: Attachment[];
	overflowDirs: DirectoryOverflowInfo[];
	maxFiles: number;
	totalSize: number;
	hasMore: boolean;
}

export interface PathAttachmentsResult {
	fileAttachments: Attachment[];
	dirAttachments: DirectoryAttachmentsResult[];
	errors?: string[];
}

export enum AttachmentErrorReason {
	TooLargeSingle = 'too-large-single',
	TooLargeTotal = 'too-large-total',
	Missing = 'missing',
	Unreadable = 'unreadable',
}

export interface AttachmentsDroppedPayload {
	dropID: string;
	x: number;
	y: number;

	// Built by backend (Go) already:
	files: Attachment[];
	directories: DirectoryAttachmentsResult[];

	errors?: string[];
	maxFilesPerDirectory: number;
}
