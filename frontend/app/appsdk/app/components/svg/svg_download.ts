import type { SvgAsset } from '@/appsdk/app/components/svg/svg_asset';
import { svgBackground, svgForDownload } from '@/appsdk/app/components/svg/svg_asset';

const MAX_PNG_DIMENSION = 8192;
const MAX_PNG_PIXELS = 16_000_000;

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob(blob => {
			if (!blob) {
				reject(new Error('The diagram image could not be encoded.'));
				return;
			}

			resolve(blob);
		}, 'image/png');
	});
}

export async function imageSourceToPng(
	source: string,
	background: string,
	size?: { width: number; height: number }
): Promise<Blob> {
	const image = new Image();

	await new Promise<void>((resolve, reject) => {
		image.onload = () => {
			resolve();
		};

		image.onerror = () => {
			reject(new Error('The diagram image could not be decoded.'));
		};

		image.src = source;
	});

	const width = size?.width ?? image.naturalWidth;
	const height = size?.height ?? image.naturalHeight;

	if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
		throw new Error('The diagram image has invalid dimensions.');
	}

	const scale = Math.min(
		2,
		MAX_PNG_DIMENSION / width,
		MAX_PNG_DIMENSION / height,
		Math.sqrt(MAX_PNG_PIXELS / (width * height))
	);

	const canvas = document.createElement('canvas');

	canvas.width = Math.max(1, Math.floor(width * scale));
	canvas.height = Math.max(1, Math.floor(height * scale));

	const context = canvas.getContext('2d');

	if (!context) {
		throw new Error('Canvas rendering is unavailable.');
	}

	context.fillStyle = background;
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(image, 0, 0, canvas.width, canvas.height);

	return canvasBlob(canvas);
}

export async function svgAssetToPng(asset: SvgAsset): Promise<Blob> {
	const blob = new Blob([svgForDownload(asset)], {
		type: 'image/svg+xml;charset=utf-8',
	});

	const url = URL.createObjectURL(blob);

	try {
		return await imageSourceToPng(url, svgBackground(asset.theme), asset);
	} finally {
		URL.revokeObjectURL(url);
	}
}
