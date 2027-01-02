/**
 * Output kind emitted by a host-backed tool.
 *
 * This contract excludes the Go enum zero value. Wails values are checked
 * before they enter this application model.
 */
export enum ToolOutputKind {
	None = 'none',
	Text = 'text',
	Image = 'image',
	File = 'file',
}

/**
 * Detail preference for an image tool output.
 */
export enum ToolOutputImageDetail {
	High = 'high',
	Low = 'low',
	Auto = 'auto',
}

export interface ToolOutputText {
	text: string;
}

export interface ToolOutputImage {
	detail: ToolOutputImageDetail;
	imageName: string;
	imageMIME: string;
	/**
	 * Base64-encoded image data.
	 */
	imageData: string;
}

export interface ToolOutputFile {
	fileName: string;
	fileMIME: string;
	/**
	 * Base64-encoded file data.
	 */
	fileData: string;
}

interface ToolOutputNone {
	kind: ToolOutputKind.None;
}

interface ToolOutputTextResult {
	kind: ToolOutputKind.Text;
	textItem: ToolOutputText;
}

interface ToolOutputImageResult {
	kind: ToolOutputKind.Image;
	imageItem: ToolOutputImage;
}

interface ToolOutputFileResult {
	kind: ToolOutputKind.File;
	fileItem: ToolOutputFile;
}

/**
 * Backend-neutral tool output.
 *
 * This is the direct model for Go `spec.ToolOutputUnion`. UI output can add
 * local URLs, but backend output always carries base64 data for binary values.
 */
export type ToolOutputUnion = ToolOutputNone | ToolOutputTextResult | ToolOutputImageResult | ToolOutputFileResult;
