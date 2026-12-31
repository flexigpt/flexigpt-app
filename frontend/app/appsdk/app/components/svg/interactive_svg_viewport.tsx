// oxlint-disable unicorn/prefer-dom-node-dataset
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

interface HitCandidate<T> {
	selection: T;
	anchor: Element;
	distance: number;
}

interface ClickCycleState {
	clientX: number;
	clientY: number;
	asset: SvgAsset | undefined;
	index: number;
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
	'[data-svg-hover]{filter:drop-shadow(0 0 2.5px rgba(59,130,246,0.9))}',
	'[data-svg-selected]{filter:drop-shadow(0 0 3.5px rgba(37,99,235,0.95))}',
	'</style></head><body></body></html>',
].join('');

const RING_DIRECTIONS: readonly (readonly [number, number])[] = [
	[1, 0],
	[Math.SQRT1_2, Math.SQRT1_2],
	[0, 1],
	[-Math.SQRT1_2, Math.SQRT1_2],
	[-1, 0],
	[-Math.SQRT1_2, -Math.SQRT1_2],
	[0, -1],
	[Math.SQRT1_2, -Math.SQRT1_2],
];

const DEFAULT_ANCHOR_SELECTOR = '[data-cell-id], [data-id], g.node, g.edge, g.cluster, g.entity';

function elementArea(element: Element): number {
	const rect = element.getBoundingClientRect();
	return Math.max(1, rect.width * rect.height);
}

function nearestSvgElement(element: Element): SVGElement | null {
	let current: Element | null = element;

	while (current) {
		if (current.namespaceURI === 'http://www.w3.org/2000/svg') {
			return current as SVGElement;
		}

		current = current.parentElement;
	}

	return null;
}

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
	const hoveredElement = useRef<Element | null>(null);
	const selectedElementRef = useRef<Element | null>(null);
	const hoverFrame = useRef<number | null>(null);
	const hoverPoint = useRef<{ clientX: number; clientY: number } | null>(null);
	const clickCycle = useRef<ClickCycleState | null>(null);

	const [transform, setTransform] = useState(INITIAL_TRANSFORM);
	const [hit, setHit] = useState<SelectionAnchor<T>>();
	const [downloadError, setDownloadError] = useState<string>();
	const [hoveringSelectable, setHoveringSelectable] = useState(false);

	const clearHoverHighlight = useCallback(() => {
		if (hoverFrame.current !== null) {
			window.cancelAnimationFrame(hoverFrame.current);
			hoverFrame.current = null;
		}

		hoverPoint.current = null;
		if (hoveredElement.current) {
			hoveredElement.current.removeAttribute('data-svg-hover');
			hoveredElement.current = null;
		}

		setHoveringSelectable(false);
	}, []);

	const clearSelectedHighlight = useCallback(() => {
		if (selectedElementRef.current) {
			selectedElementRef.current.removeAttribute('data-svg-selected');
			selectedElementRef.current = null;
		}
	}, []);

	const installSvg = useCallback(() => {
		const target = frame.current?.contentDocument;

		if (!asset || !target?.body) {
			return;
		}
		if (hoverFrame.current !== null) {
			window.cancelAnimationFrame(hoverFrame.current);
			hoverFrame.current = null;
		}

		hoverPoint.current = null;
		hoveredElement.current?.removeAttribute('data-svg-hover');
		selectedElementRef.current?.removeAttribute('data-svg-selected');
		hoveredElement.current = null;
		selectedElementRef.current = null;
		clickCycle.current = null;
		setHoveringSelectable(false);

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

	useEffect(() => {
		if (!selection) {
			clearSelectedHighlight();
			clickCycle.current = null;
		}
	}, [selection, clearSelectedHighlight]);

	useEffect(() => {
		if (disabled || dimmed) {
			// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			clearHoverHighlight();
		}
	}, [clearHoverHighlight, dimmed, disabled]);

	useEffect(() => {
		return () => {
			if (hoverFrame.current !== null) {
				window.cancelAnimationFrame(hoverFrame.current);
			}
		};
	}, []);

	const anchor = hit && hit.asset === asset && Object.is(hit.selection, selection) ? hit : undefined;

	const fit = useCallback(() => {
		clickCycle.current = null;
		setTransform(INITIAL_TRANSFORM);
	}, []);

	const zoom = useCallback((factor: number, x = 0, y = 0) => {
		clickCycle.current = null;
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

	const collectCandidates = useCallback(
		(clientX: number, clientY: number): HitCandidate<T>[] => {
			const element = frame.current;
			const document = element?.contentDocument;

			if (!element || !document || !resolveSelection || element.clientWidth <= 0 || element.clientHeight <= 0) {
				return [];
			}

			const rect = element.getBoundingClientRect();

			if (rect.width <= 0 || rect.height <= 0) {
				return [];
			}

			const scaleX = element.clientWidth / rect.width;
			const scaleY = element.clientHeight / rect.height;
			const cx = (clientX - rect.left) * scaleX;
			const cy = (clientY - rect.top) * scaleY;

			const visitedRaw = new Set<Element>();
			const seenAnchors = new Set<Element>();
			const candidates: HitCandidate<T>[] = [];

			const probePoint = (px: number, py: number, distance: number) => {
				const stack =
					typeof document.elementsFromPoint === 'function'
						? document.elementsFromPoint(px, py)
						: [document.elementFromPoint(px, py)].filter((item): item is Element => item !== null);

				for (const raw of stack) {
					const target = nearestSvgElement(raw);

					if (!target || visitedRaw.has(raw)) {
						continue;
					}

					visitedRaw.add(raw);

					const resolved = resolveSelection(target);

					if (!resolved) {
						continue;
					}

					const resolvedAnchor = resolveAnchor?.(target, resolved) ?? target.closest(DEFAULT_ANCHOR_SELECTOR) ?? target;

					if (seenAnchors.has(resolvedAnchor)) {
						continue;
					}

					seenAnchors.add(resolvedAnchor);
					candidates.push({
						selection: resolved,
						anchor: resolvedAnchor,
						distance,
					});
				}
			};

			probePoint(cx, cy, 0);

			const probeRing = (screenRadius: number) => {
				for (const [dx, dy] of RING_DIRECTIONS) {
					probePoint(cx + dx * screenRadius * scaleX, cy + dy * screenRadius * scaleY, screenRadius);
				}
			};

			probeRing(4);

			if (candidates.length === 0) {
				probeRing(8);
			}

			if (candidates.length > 1 && candidates[0].distance === 0) {
				const primary = candidates[0];
				const primaryRect = primary.anchor.getBoundingClientRect();
				const primaryArea = elementArea(primary.anchor);

				const nearChildIndex = candidates.findIndex((candidate, index) => {
					if (index === 0 || candidate.distance === 0 || candidate.distance > 5) {
						return false;
					}

					if (candidate.anchor.contains(primary.anchor)) {
						return false;
					}

					const rec = candidate.anchor.getBoundingClientRect();
					const enclosed =
						rec.left >= primaryRect.left - 4 &&
						rec.right <= primaryRect.right + 4 &&
						rec.top >= primaryRect.top - 4 &&
						rec.bottom <= primaryRect.bottom + 4;

					return (
						(primary.anchor.contains(candidate.anchor) || enclosed) && primaryArea > elementArea(candidate.anchor) * 4
					);
				});

				if (nearChildIndex > 0) {
					const [promoted] = candidates.splice(nearChildIndex, 1);
					candidates.unshift(promoted);
				}
			}

			return candidates;
		},
		[resolveAnchor, resolveSelection]
	);

	const scheduleHoverProbe = (clientX: number, clientY: number) => {
		if (drag.current || disabled || dimmed || !asset || !resolveSelection) {
			clearHoverHighlight();
			return;
		}

		hoverPoint.current = { clientX, clientY };

		if (hoverFrame.current !== null) {
			return;
		}

		hoverFrame.current = window.requestAnimationFrame(() => {
			hoverFrame.current = null;

			const point = hoverPoint.current;

			if (!point || drag.current) {
				return;
			}

			const nextAnchor = collectCandidates(point.clientX, point.clientY)[0]?.anchor ?? null;

			if (hoveredElement.current !== nextAnchor) {
				hoveredElement.current?.removeAttribute('data-svg-hover');
				hoveredElement.current = nextAnchor;

				if (nextAnchor) {
					nextAnchor.setAttribute('data-svg-hover', 'true');
				}
			}

			setHoveringSelectable(Boolean(nextAnchor));
		});
	};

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

		if (!current) {
			scheduleHoverProbe(event.clientX, event.clientY);
			return;
		}

		if (current.pointerID !== event.pointerId) {
			return;
		}

		const dx = event.clientX - current.clientX;
		const dy = event.clientY - current.clientY;

		if (!current.moved && Math.hypot(dx, dy) < 4) {
			return;
		}

		current.moved = true;
		clickCycle.current = null;
		clearHoverHighlight();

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

		if (!element || element.clientWidth <= 0 || element.clientHeight <= 0) {
			return;
		}
		const candidates = collectCandidates(event.clientX, event.clientY);
		if (candidates.length === 0) {
			clickCycle.current = null;
			clearSelectedHighlight();
			setHit(undefined);
			onSelectionChange(null);
			return;
		}

		const previousCycle = clickCycle.current;
		const sameSpot =
			previousCycle !== null &&
			previousCycle.asset === asset &&
			Math.hypot(event.clientX - previousCycle.clientX, event.clientY - previousCycle.clientY) <= 6;
		const chosenIndex = sameSpot && candidates.length > 1 ? (previousCycle.index + 1) % candidates.length : 0;
		const chosen = candidates[chosenIndex];

		clickCycle.current = {
			clientX: event.clientX,
			clientY: event.clientY,
			asset,
			index: chosenIndex,
		};

		clearSelectedHighlight();
		selectedElementRef.current = chosen.anchor;
		chosen.anchor.setAttribute('data-svg-selected', 'true');

		const bounds = chosen.anchor.getBoundingClientRect();
		const x = Math.max(0, Math.min(1, (bounds.left + bounds.width / 2) / element.clientWidth));
		const y = Math.max(0, Math.min(1, bounds.top / element.clientHeight));
		setHit({
			selection: chosen.selection,
			asset,
			x,
			y,
		});

		onSelectionChange(chosen.selection);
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
				className={`absolute inset-0 touch-none select-none active:cursor-grabbing ${
					hoveringSelectable ? 'cursor-pointer' : 'cursor-grab'
				}`}
				aria-hidden="true"
				onPointerDown={beginDrag}
				onPointerMove={moveDrag}
				onPointerUp={finishDrag}
				onPointerLeave={clearHoverHighlight}
				onPointerCancel={() => {
					drag.current = null;
					clickCycle.current = null;
					clearHoverHighlight();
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
