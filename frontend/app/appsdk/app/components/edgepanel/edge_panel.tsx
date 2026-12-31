import type { CSSProperties, ReactNode } from 'react';
import { forwardRef, useId, useLayoutEffect, useRef } from 'react';
import { LuChevronsDown, LuChevronsLeft, LuChevronsRight, LuChevronsUp } from 'react-icons/lu';

import type { HoverTipPlacement } from '@/appsdk/app/components/patterns/hover_tip';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

/** @public */
export type EdgePanelEdge = 'bottom' | 'left' | 'right';

/** @public */
export type EdgePanelMode = 'overlay' | 'docked';

/** @public */
export type EdgePanelChromeMode = EdgePanelMode | 'overlay-desktop';

/** @public */
export type EdgePanelActionOrientation = 'horizontal' | 'vertical';

export interface EdgePanelProps {
	edge: EdgePanelEdge;

	/**
	 * Overlay panels anchor to a positioned workspace. When used as grid items,
	 * they span that workspace instead of a collapsed edge grid track.
	 * Docked panels participate in their parent's normal layout.
	 */
	mode?: EdgePanelMode;

	/**
	 * Controls whether the status, puller, and action tabs consume layout
	 * space independently from the expandable sleeve body.
	 *
	 * Overlay sleeves always overlay their chrome. `overlay-desktop` applies
	 * overlay chrome from 1024px upward and keeps normal docked chrome below
	 * that breakpoint.
	 */
	chromeMode?: EdgePanelChromeMode;

	open: boolean;
	onOpenChange: (open: boolean) => void;

	label: string;

	openLabel?: string;
	closeLabel?: string;

	openIcon?: ReactNode;
	closeIcon?: ReactNode;

	toggleDisabled?: boolean;

	/**
	 * Optional status tip attached to the opener tab. It replaces the ordinary
	 * open/close hover label while it is shown.
	 */
	toggleTip?: ReactNode;

	/**
	 * Controls the optional status tip. It defaults to `!open`, so the tip is
	 * shown while the sleeve is closed and hidden while it is open.
	 */
	toggleTipOpen?: boolean;

	/**
	 * Bottom panels only. Render the controlled tip above the projecting
	 * tabs instead of using a hover tooltip. The toggle retains its
	 * accessible label when the status is hidden.
	 */
	toggleTipOnRail?: boolean;

	/**
	 * Overrides the edge-specific placement used by the optional status tip.
	 */
	toggleTipPlacement?: HoverTipPlacement;

	/**
	 * Classes applied only while the optional status tip is shown.
	 */
	toggleTipClassName?: string;

	/**
	 * Bottom panels: left and right projecting action tabs.
	 * Side panels: top and bottom projecting action tabs.
	 */
	startActions?: ReactNode;
	endActions?: ReactNode;

	startOrientation?: EdgePanelActionOrientation;
	endOrientation?: EdgePanelActionOrientation;

	startActionsLabel?: string;
	endActionsLabel?: string;

	/**
	 * Complete bottom sleeve width, including its projecting tabs.
	 *
	 * The default responsive width is 11/12 and 5/6 at XL.
	 */
	bottomWidth?: CSSProperties['width'];

	/**
	 * Complete height of a left or right sleeve.
	 *
	 * The sleeve is vertically centered on the workspace edge.
	 */
	sideHeight?: CSSProperties['height'];

	/**
	 * Expanded side body width, excluding the projecting tabs.
	 */
	sideWidth?: CSSProperties['width'];

	/**
	 * Maximum total height for a bottom sleeve.
	 * Maximum total width for a side sleeve.
	 */
	maxExtent?: CSSProperties['maxWidth'];

	children: ReactNode;

	className?: string;

	/**
	 * Optional positioning-layer classes.
	 *
	 * The positioning layer is transparent by default.
	 */
	railClassName?: string;

	/**
	 * Content surface classes, including application-selected padding.
	 * Defaults to p-1.
	 */
	bodyClassName?: string;

	toggleClassName?: string;
}

interface EdgePanelActionMarkerProps {
	position: 'start' | 'end';
	orientation: EdgePanelActionOrientation;
	label?: string;
	children?: ReactNode;
}

function EdgePanelActionMarker({ position, orientation, label, children }: EdgePanelActionMarkerProps) {
	return (
		<div
			role={label ? 'group' : undefined}
			aria-label={label}
			data-edge-panel-actions={position}
			data-orientation={orientation}
			className={[
				'sdk-edge-panel__marker',
				`sdk-edge-panel__marker--${position}`,
				'app-scrollbar-thin bg-base-200 border-base-300',
			].join(' ')}
		>
			{children}
		</div>
	);
}

function DefaultPanelIcon({ edge, open }: { edge: EdgePanelEdge; open: boolean }) {
	const size = 20;

	switch (edge) {
		case 'bottom':
			return open ? <LuChevronsDown size={size} aria-hidden="true" /> : <LuChevronsUp size={size} aria-hidden="true" />;

		case 'left':
			return open ? (
				<LuChevronsLeft size={size} aria-hidden="true" />
			) : (
				<LuChevronsRight size={size} aria-hidden="true" />
			);

		case 'right':
			return open ? (
				<LuChevronsRight size={size} aria-hidden="true" />
			) : (
				<LuChevronsLeft size={size} aria-hidden="true" />
			);
	}
}

const toggleLabelTipPlacements = {
	bottom: 'top',
	left: 'right',
	right: 'left',
} as const;

const toggleStatusTipPlacements = {
	bottom: 'top',
	left: 'bottom-start',
	right: 'bottom-end',
} as const;

/**
 * A controlled edge-attached workspace sleeve.
 *
 * The marker positioning layer is transparent. Only the individual
 * projecting tabs and the expanded surface intercept pointer events.
 *
 * Neither collapse nor expansion replaces the content subtree.
 */
export const EdgePanel = forwardRef<HTMLDivElement, EdgePanelProps>(function EdgePanel(
	{
		edge,
		mode = 'overlay',
		chromeMode: requestedChromeMode = 'docked',
		open,
		onOpenChange,
		label,
		openLabel,
		closeLabel,
		openIcon,
		closeIcon,
		toggleDisabled = false,
		toggleTip,
		toggleTipOpen,
		toggleTipOnRail = false,
		toggleTipPlacement,
		toggleTipClassName = '',
		startActions,
		endActions,
		startOrientation,
		endOrientation,
		startActionsLabel,
		endActionsLabel,
		bottomWidth,
		sideHeight = 'calc(100% - 2rem)',
		sideWidth = '24rem',
		maxExtent,
		children,
		className = '',
		railClassName = '',
		bodyClassName = 'p-1',
		toggleClassName = '',
	},
	ref
) {
	const contentID = useId();

	const toggleRef = useRef<HTMLButtonElement>(null);
	const bodyRef = useRef<HTMLDivElement>(null);

	const bottom = edge === 'bottom';
	const chromeMode = mode === 'overlay' ? 'overlay' : requestedChromeMode;

	const defaultOrientation: EdgePanelActionOrientation = bottom ? 'horizontal' : 'vertical';

	const toggleLabel = open ? (closeLabel ?? `Collapse ${label}`) : (openLabel ?? `Open ${label}`);

	const toggleIcon = open ? closeIcon : openIcon;
	const hasToggleTip =
		toggleTip !== null &&
		toggleTip !== undefined &&
		toggleTip !== false &&
		toggleTip !== true &&
		!(typeof toggleTip === 'string' && toggleTip.trim() === '');
	const showToggleTip = hasToggleTip && (toggleTipOpen ?? !open);
	const toggleTipContent = showToggleTip ? toggleTip : toggleLabel;
	const resolvedToggleTipPlacement = showToggleTip
		? (toggleTipPlacement ?? toggleStatusTipPlacements[edge])
		: toggleLabelTipPlacements[edge];

	const frameStyle: CSSProperties = bottom
		? {
				width: bottomWidth,
				maxHeight: maxExtent ?? '75%',
			}
		: {
				height: sideHeight,
				maxWidth: maxExtent ?? '90%',
			};

	if (mode === 'overlay') {
		// An absolutely positioned grid item otherwise uses its assigned grid
		// area as its containing block. An edge row can collapse to zero.
		frameStyle.gridColumn = '1 / -1';
		frameStyle.gridRow = '1 / -1';
	}

	const revealStyle: CSSProperties | undefined = bottom
		? undefined
		: {
				width: open ? sideWidth : 0,
			};

	useLayoutEffect(() => {
		const body = bodyRef.current;

		if (open || !body) {
			return;
		}

		if (body.contains(body.ownerDocument.activeElement)) {
			toggleRef.current?.focus({ preventScroll: true });
		}
	}, [open]);

	const renderTipOnRail = bottom && toggleTipOnRail;
	const toggleButton = (
		<button
			ref={toggleRef}
			type="button"
			data-edge-panel-toggle
			disabled={toggleDisabled}
			aria-label={toggleLabel}
			aria-controls={contentID}
			aria-expanded={open}
			className={[
				'sdk-edge-panel__toggle-button',
				'text-base-content/75 hover:text-base-content outline-none focus:ring-0 focus:outline-none focus-visible:ring-0 focus-visible:outline-none',
				toggleClassName,
			].join(' ')}
			onClick={() => {
				if (toggleDisabled) {
					return;
				}

				toggleRef.current?.focus({ preventScroll: true });
				onOpenChange(!open);
			}}
		>
			<span aria-hidden="true" className="inline-flex items-center justify-center">
				{toggleIcon ?? <DefaultPanelIcon edge={edge} open={open} />}
			</span>
		</button>
	);

	const toggle = (
		<div
			className={[
				'sdk-edge-panel__marker sdk-edge-panel__marker--toggle',
				'bg-base-200 border-base-300 shadow-xs transition-colors motion-reduce:transition-none',
				toggleDisabled ? '' : 'hover:bg-base-300',
			].join(' ')}
		>
			{renderTipOnRail ? (
				toggleButton
			) : (
				<HoverTip
					content={toggleTipContent}
					placement={resolvedToggleTipPlacement}
					gutter={showToggleTip ? 10 : 8}
					forceVisible={showToggleTip}
					tooltipClassName={showToggleTip ? toggleTipClassName : ''}
					wrapperClassName="inline-flex size-full items-center justify-center"
				>
					{toggleButton}
				</HoverTip>
			)}
		</div>
	);

	const start = (
		<EdgePanelActionMarker
			position="start"
			orientation={startOrientation ?? defaultOrientation}
			label={startActionsLabel}
		>
			{startActions}
		</EdgePanelActionMarker>
	);

	const end = (
		<EdgePanelActionMarker position="end" orientation={endOrientation ?? defaultOrientation} label={endActionsLabel}>
			{endActions}
		</EdgePanelActionMarker>
	);

	return (
		<div
			ref={ref}
			style={frameStyle}
			data-edge-panel={edge}
			data-edge-panel-mode={mode}
			data-edge-panel-chrome-mode={chromeMode}
			data-state={open ? 'open' : 'closed'}
			className={[
				'sdk-edge-panel app-no-drag z-20 shrink-0',
				bottom && bottomWidth === undefined ? 'w-11/12 xl:w-5/6' : '',
				className,
			].join(' ')}
		>
			<div data-edge-panel-chrome className="sdk-edge-panel__chrome">
				{renderTipOnRail && showToggleTip && (
					<div data-edge-panel-status className="sdk-edge-panel__status">
						<div className={toggleTipClassName}>{toggleTip}</div>
					</div>
				)}
				<div data-edge-panel-rail className={['sdk-edge-panel__markers', railClassName].join(' ')}>
					{bottom ? start : toggle}
					{bottom ? toggle : start}
					{end}
				</div>
			</div>

			<div data-edge-panel-reveal className="sdk-edge-panel__reveal" style={revealStyle}>
				<div
					ref={bodyRef}
					id={contentID}
					// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
					role="region"
					aria-label={label}
					aria-hidden={!open}
					inert={!open}
					data-edge-panel-body
					data-edge-panel-surface
					className="sdk-edge-panel__viewport"
				>
					<div
						className={[
							'sdk-edge-panel__surface',
							'app-scrollbar-thin bg-base-200 border-base-300',
							bodyClassName,
						].join(' ')}
					>
						{children}
					</div>
				</div>
			</div>
		</div>
	);
});
