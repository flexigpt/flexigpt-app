import type { CSSProperties, ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LuExpand, LuMaximize, LuMinus, LuMoon, LuPlus, LuSun, LuX } from 'react-icons/lu';

import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import type { SvgAsset, SvgTheme } from '@/appsdk/app/components/svg/svg_asset';
import { ModalDialogLayout } from '@/appsdk/app/components/modal/modal_layout';
import { DownloadButton } from '@/appsdk/app/components/patterns/download_button';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';
import { svgBackground, svgForDownload } from '@/appsdk/app/components/svg/svg_asset';
import { imageSourceToPng, svgAssetToPng } from '@/appsdk/app/components/svg/svg_download';

interface Transform {
	x: number;
	y: number;
	scale: number;
}

interface DragState {
	pointerID: number;
	clientX: number;
	clientY: number;
	transform: Transform;
	moved: boolean;
}

interface SelectionAnchor<T> {
	selection: T;
	asset: SvgAsset | undefined;
	x: number;
	y: number;
}

export interface InteractiveSvgViewportProps<T = never> {
	asset?: SvgAsset;

	/**
	 * Non-interactive image mode for existing image-based consumers.
	 */
	imageSrc?: string;

	theme?: SvgTheme;
	onThemeChange?: (theme: SvgTheme) => void;

	selection?: T | null;
	resolveSelection?: (target: SVGElement) => T | null;
	resolveAnchor?: (target: SVGElement, selection: T) => Element | null;
	onSelectionChange?: (selection: T | null) => void;

	renderSelection?: (selection: T, options: { closeExpanded: () => void }) => ReactNode;

	filePrefix?: string;
	label?: string;
	className?: string;
	style?: CSSProperties;
	dimmed?: boolean;
	disabled?: boolean;
	allowExpand?: boolean;
	onClose?: () => void;
}

const INITIAL_TRANSFORM: Transform = {
	x: 0,
	y: 0,
	scale: 1,
};

const VIEWPORT_DOCUMENT = [
	'<!doctype html>',
	'<html><head>',
	'<meta charset="utf-8">',
	'<meta http-equiv="Content-Security-Policy" ',
	"content=\"default-src 'none'; style-src 'unsafe-inline'; ",
	"img-src 'none'; font-src 'none'; connect-src 'none'; ",
	"object-src 'none'; base-uri 'none'; form-action 'none'\">",
	'<style>',
	'html,body{width:100%;height:100%;margin:0;overflow:hidden}',
	'body>svg{width:100%!important;height:100%!important;display:block}',
	'</style></head><body></body></html>',
].join('');

function clampScale(scale: number): number {
	return Math.max(0.1, Math.min(16, scale));
}

function ViewportButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
	return (
		<HoverTip content={label} placement="bottom">
			<button type="button" className="btn btn-ghost btn-xs btn-circle shrink-0" aria-label={label} onClick={onClick}>
				{children}
			</button>
		</HoverTip>
	);
}

function ViewportSurface<T>({
	asset,
	imageSrc,
	theme = asset?.theme ?? 'light',
	onThemeChange,
	selection,
	resolveSelection,
	resolveAnchor,
	onSelectionChange,
	renderSelection,
	filePrefix = 'diagram',
	label = 'Diagram',
	className = '',
	style,
	dimmed = false,
	disabled = false,
	onClose,
	onExpand,
	closeExpanded,
}: InteractiveSvgViewportProps<T> & {
	onExpand?: () => void;
	closeExpanded: () => void;
}) {
	const surface = useRef<HTMLDivElement>(null);
	const frame = useRef<HTMLIFrameElement>(null);
	const drag = useRef<DragState | null>(null);

	const [transform, setTransform] = useState(INITIAL_TRANSFORM);
	const [hit, setHit] = useState<SelectionAnchor<T>>();
	const [downloadError, setDownloadError] = useState<string>();

	const installSvg = useCallback(() => {
		const target = frame.current?.contentDocument;

		if (!asset || !target?.body) {
			return;
		}

		const parsed = new DOMParser().parseFromString(asset.markup, 'image/svg+xml');

		if (parsed.querySelector('parsererror')) {
			return;
		}

		const root = target.importNode(parsed.documentElement, true);

		target.body.replaceChildren(root);
	}, [asset]);

	useLayoutEffect(() => {
		installSvg();
	}, [installSvg]);

	const anchor = hit && hit.asset === asset && Object.is(hit.selection, selection) ? hit : undefined;

	const fit = useCallback(() => {
		setTransform(INITIAL_TRANSFORM);
	}, []);

	const zoom = useCallback((factor: number, x = 0, y = 0) => {
		setTransform(previous => {
			const scale = clampScale(previous.scale * factor);
			const ratio = scale / previous.scale;

			return {
				x: x - (x - previous.x) * ratio,
				y: y - (y - previous.y) * ratio,
				scale,
			};
		});
	}, []);

	useEffect(() => {
		const element = surface.current;

		if (!element) {
			return;
		}

		const wheel = (event: WheelEvent) => {
			if (event.target instanceof Element && event.target.closest('[data-svg-control]')) {
				return;
			}

			event.preventDefault();

			const rect = element.getBoundingClientRect();

			zoom(
				Math.exp(-Math.max(-150, Math.min(150, event.deltaY)) * 0.002),
				event.clientX - rect.left - rect.width / 2,
				event.clientY - rect.top - rect.height / 2
			);
		};

		element.addEventListener('wheel', wheel, { passive: false });

		return () => {
			element.removeEventListener('wheel', wheel);
		};
	}, [zoom]);

	const beginDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || !event.isPrimary) {
			return;
		}

		event.currentTarget.setPointerCapture(event.pointerId);

		drag.current = {
			pointerID: event.pointerId,
			clientX: event.clientX,
			clientY: event.clientY,
			transform,
			moved: false,
		};
	};

	const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
		const current = drag.current;

		if (!current || current.pointerID !== event.pointerId) {
			return;
		}

		const dx = event.clientX - current.clientX;
		const dy = event.clientY - current.clientY;

		if (!current.moved && Math.hypot(dx, dy) < 4) {
			return;
		}

		current.moved = true;

		setTransform({
			...current.transform,
			x: current.transform.x + dx,
			y: current.transform.y + dy,
		});
	};

	const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
		const current = drag.current;

		if (!current || current.pointerID !== event.pointerId) {
			return;
		}

		drag.current = null;

		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}

		if (current.moved || disabled || dimmed || !resolveSelection || !onSelectionChange) {
			return;
		}

		const element = frame.current;
		const document = element?.contentDocument;

		if (!element || !document) {
			return;
		}

		const rect = element.getBoundingClientRect();

		if (rect.width <= 0 || rect.height <= 0) {
			return;
		}

		const x = ((event.clientX - rect.left) * element.clientWidth) / rect.width;
		const y = ((event.clientY - rect.top) * element.clientHeight) / rect.height;

		const target = document.elementFromPoint(x, y);

		if (!target || target.namespaceURI !== 'http://www.w3.org/2000/svg') {
			setHit(undefined);
			onSelectionChange(null);
			return;
		}

		const resolved = resolveSelection(target as SVGElement);

		if (!resolved) {
			setHit(undefined);
			onSelectionChange(null);
			return;
		}

		const selectedElement =
			resolveAnchor?.(target as SVGElement, resolved) ??
			target.closest('[data-cell-id], [data-id], g.node, g.edge, g.cluster, g.entity') ??
			target;

		const bounds = selectedElement.getBoundingClientRect();

		setHit({
			selection: resolved,
			asset,
			x: (bounds.left + bounds.width / 2) / element.clientWidth,
			y: bounds.top / element.clientHeight,
		});

		onSelectionChange(resolved);
	};

	const downloadFailure = (cause: unknown) => {
		setDownloadError(getErrorMessage(cause, 'The diagram could not be downloaded.'));
	};

	const background = asset ? svgBackground(asset.theme) : svgBackground(theme);

	return (
		<div
			ref={surface}
			className={`relative size-full min-h-0 min-w-0 overflow-hidden ${className}`}
			style={{ backgroundColor: background, ...style }}
			aria-label={label}
			data-svg-viewport
		>
			<div
				className="pointer-events-none absolute inset-0"
				style={{
					transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
					transformOrigin: '50% 50%',
					opacity: dimmed ? 0.4 : 1,
				}}
			>
				{asset ? (
					<iframe
						ref={frame}
						title={label}
						sandbox="allow-same-origin"
						referrerPolicy="no-referrer"
						srcDoc={VIEWPORT_DOCUMENT}
						onLoad={installSvg}
						tabIndex={-1}
						className="pointer-events-none size-full border-0"
					/>
				) : imageSrc ? (
					<img src={imageSrc} alt={label} draggable={false} className="pointer-events-none size-full object-contain" />
				) : null}
			</div>

			<div
				className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing"
				aria-hidden="true"
				onPointerDown={beginDrag}
				onPointerMove={moveDrag}
				onPointerUp={finishDrag}
				onPointerCancel={() => {
					drag.current = null;
				}}
				onDoubleClick={fit}
			/>

			{selection && anchor && renderSelection && !dimmed ? (
				<div
					data-svg-control
					className="absolute z-10 max-w-[calc(100%-1rem)]"
					style={{
						left: `clamp(8rem, calc(${50 + (anchor.x - 0.5) * 100 * transform.scale}% + ${transform.x}px), calc(100% - 8rem))`,
						top: `clamp(4rem, calc(${50 + (anchor.y - 0.5) * 100 * transform.scale}% + ${transform.y}px - 8px), calc(100% - 1rem))`,
						transform: 'translate(-50%, -100%)',
					}}
				>
					{renderSelection(selection, { closeExpanded })}
				</div>
			) : null}

			<div
				data-svg-control
				className="bg-base-200/95 border-base-content/10 absolute inset-x-0 top-2 z-10 mx-auto flex w-fit max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-0.5 rounded-full border p-1 shadow-sm backdrop-blur-sm"
			>
				{onThemeChange ? (
					<ViewportButton
						label={theme === 'dark' ? 'Use light diagram theme' : 'Use dark diagram theme'}
						onClick={() => {
							onThemeChange(theme === 'dark' ? 'light' : 'dark');
						}}
					>
						{theme === 'dark' ? <LuSun size={16} /> : <LuMoon size={16} />}
					</ViewportButton>
				) : null}

				<ViewportButton
					label="Zoom out"
					onClick={() => {
						zoom(1 / 1.2);
					}}
				>
					<LuMinus size={16} />
				</ViewportButton>

				<button
					type="button"
					className="btn btn-ghost btn-xs min-w-12 rounded-lg px-1 text-xs tabular-nums"
					onClick={fit}
					title="Reset zoom"
				>
					{Math.round(transform.scale * 100)}%
				</button>

				<ViewportButton
					label="Zoom in"
					onClick={() => {
						zoom(1.2);
					}}
				>
					<LuPlus size={16} />
				</ViewportButton>

				<ViewportButton label="Fit to screen" onClick={fit}>
					<LuMaximize size={16} />
				</ViewportButton>

				{onExpand ? (
					<ViewportButton label="Expand diagram" onClick={onExpand}>
						<LuExpand size={16} />
					</ViewportButton>
				) : null}

				{asset ? (
					<DownloadButton
						size={14}
						label="SVG"
						aria-label="Download SVG"
						className="btn btn-ghost btn-xs rounded-lg"
						valueFetcher={async () => ({
							content: svgForDownload(asset),
							fileName: `${filePrefix}.svg`,
							extension: 'svg',
							filterDisplayName: 'SVG diagram',
						})}
						onDownloadError={downloadFailure}
						onDownloaded={() => {
							setDownloadError(undefined);
						}}
					/>
				) : null}

				{asset || imageSrc ? (
					<DownloadButton
						size={14}
						label="PNG"
						isBinary
						aria-label="Download PNG"
						className="btn btn-ghost btn-xs rounded-lg"
						valueFetcher={async () => {
							const content = asset ? await svgAssetToPng(asset) : await imageSourceToPng(imageSrc ?? '', background);

							return {
								content,
								fileName: `${filePrefix}.png`,
								extension: 'png',
								filterDisplayName: 'PNG diagram',
							};
						}}
						onDownloadError={downloadFailure}
						onDownloaded={() => {
							setDownloadError(undefined);
						}}
					/>
				) : null}

				{onClose ? (
					<ViewportButton label="Close expanded diagram" onClick={onClose}>
						<LuX size={16} />
					</ViewportButton>
				) : null}
			</div>

			{downloadError ? (
				<div
					data-svg-control
					role="alert"
					className="alert alert-error absolute inset-x-2 bottom-2 z-20 rounded-xl text-xs"
				>
					<span>{downloadError}</span>
					<button
						type="button"
						className="btn btn-ghost btn-xs"
						onClick={() => {
							setDownloadError(undefined);
						}}
					>
						Dismiss
					</button>
				</div>
			) : null}
		</div>
	);
}

export function InteractiveSvgViewport<T = never>(props: InteractiveSvgViewportProps<T>) {
	const [expanded, setExpanded] = useState(false);

	const closeExpanded = useCallback(() => {
		setExpanded(false);
	}, []);

	return (
		<>
			<ViewportSurface
				{...props}
				closeExpanded={closeExpanded}
				onExpand={
					props.allowExpand === false
						? undefined
						: () => {
								setExpanded(true);
							}
				}
			/>

			{expanded ? (
				<ModalDialogLayout
					isOpen
					onClose={closeExpanded}
					aria-label={`Expanded ${props.label ?? 'diagram'}`}
					data-local-shortcuts="true"
				>
					<div className="modal-box h-[96dvh] max-h-[96dvh] w-[96vw] max-w-[96vw] overflow-hidden rounded-2xl p-0">
						<ViewportSurface {...props} className="" onClose={closeExpanded} closeExpanded={closeExpanded} />
					</div>
				</ModalDialogLayout>
			) : null}
		</>
	);
}
