import type { CSSProperties, ReactNode } from 'react';
import { forwardRef, useId, useLayoutEffect, useRef } from 'react';
import { LuChevronsDown, LuChevronsLeft, LuChevronsRight, LuChevronsUp } from 'react-icons/lu';

import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

/** @public */
export type EdgePanelEdge = 'bottom' | 'left' | 'right';

/** @public */
export type EdgePanelMode = 'overlay' | 'docked';

/** @public */
export type EdgePanelActionOrientation = 'horizontal' | 'vertical';

export interface EdgePanelProps {
	edge: EdgePanelEdge;

	/**
	 * Overlay panels anchor to a positioned workspace.
	 * Docked panels participate in the parent's flex or grid layout.
	 */
	mode?: EdgePanelMode;

	open: boolean;

	onOpenChange: (open: boolean) => void;

	/**
	 * Accessible name of the expandable content.
	 */
	label: string;

	openLabel?: string;
	closeLabel?: string;

	openIcon?: ReactNode;
	closeIcon?: ReactNode;

	toggleDisabled?: boolean;

	/**
	 * Bottom: left and right.
	 * Sides: top and bottom.
	 */
	startActions?: ReactNode;
	endActions?: ReactNode;

	startOrientation?: EdgePanelActionOrientation;
	endOrientation?: EdgePanelActionOrientation;

	startActionsLabel?: string;
	endActionsLabel?: string;

	/**
	 * Width of the expanded body, excluding the action rail.
	 * Used only for left and right panels.
	 */
	sideWidth?: CSSProperties['width'];

	/**
	 * Maximum total height for bottom panels.
	 * Maximum total width for side panels.
	 */
	maxExtent?: CSSProperties['maxWidth'];

	children: ReactNode;

	className?: string;
	railClassName?: string;
	bodyClassName?: string;
	toggleClassName?: string;
}

interface EdgePanelActionSlotProps {
	children?: ReactNode;
	orientation: EdgePanelActionOrientation;
	edge: EdgePanelEdge;
	end?: boolean;
	label?: string;
}

function EdgePanelActionSlot({ children, orientation, edge, end = false, label }: EdgePanelActionSlotProps) {
	const bottom = edge === 'bottom';
	const horizontal = orientation === 'horizontal';

	const alignment = bottom
		? end
			? 'my-auto ml-auto'
			: 'my-auto mr-auto'
		: end
			? 'mx-auto mt-auto'
			: 'mx-auto mb-auto';

	return (
		<div
			className={[
				'app-scrollbar-thin flex min-h-0 min-w-0 overflow-auto overscroll-contain',
				bottom ? 'max-h-32' : 'max-w-40',
			].join(' ')}
		>
			<div
				role={label ? 'group' : undefined}
				aria-label={label}
				className={['flex shrink-0 items-center gap-1', horizontal ? 'flex-row' : 'flex-col', alignment].join(' ')}
			>
				{children}
			</div>
		</div>
	);
}

function DefaultPanelIcon({ edge, open }: { edge: EdgePanelEdge; open: boolean }) {
	const size = 22;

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

const overlayClasses: Record<EdgePanelEdge, string> = {
	bottom: 'absolute inset-x-0 bottom-0',
	left: 'absolute inset-y-0 left-0',
	right: 'absolute inset-y-0 right-0',
};

const surfaceClasses: Record<EdgePanelEdge, string> = {
	bottom: 'w-full flex-col rounded-t-2xl border-x border-t',
	left: 'h-full flex-row-reverse rounded-r-2xl border-y border-r',
	right: 'h-full flex-row rounded-l-2xl border-y border-l',
};

const railClasses: Record<EdgePanelEdge, string> = {
	bottom: 'min-h-12 min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch',
	left: 'min-h-0 min-w-12 grid-rows-[auto_minmax(0,1fr)_minmax(0,1fr)] justify-items-stretch',
	right: 'min-h-0 min-w-12 grid-rows-[auto_minmax(0,1fr)_minmax(0,1fr)] justify-items-stretch',
};

const tipPlacements = {
	bottom: 'top',
	left: 'right',
	right: 'left',
} as const;

/**
 * Controlled, non-modal workspace surface.
 *
 * Collapse preserves component identity and authored state. The application
 * owns activation, focus policy, submission policy and persistence.
 *
 * Overlay mode requires a positioned, bounded workspace parent.
 */
export const EdgePanel = forwardRef<HTMLDivElement, EdgePanelProps>(function EdgePanel(
	{
		edge,
		mode = 'overlay',
		open,
		onOpenChange,
		label,
		openLabel,
		closeLabel,
		openIcon,
		closeIcon,
		toggleDisabled = false,
		startActions,
		endActions,
		startOrientation,
		endOrientation,
		startActionsLabel,
		endActionsLabel,
		sideWidth = '24rem',
		maxExtent,
		children,
		className = '',
		railClassName = '',
		bodyClassName = '',
		toggleClassName = '',
	},
	ref
) {
	const contentID = useId();
	const toggleRef = useRef<HTMLButtonElement>(null);
	const bodyRef = useRef<HTMLDivElement>(null);

	const bottom = edge === 'bottom';

	const defaultOrientation: EdgePanelActionOrientation = bottom ? 'horizontal' : 'vertical';

	const toggleLabel = open ? (closeLabel ?? `Collapse ${label}`) : (openLabel ?? `Open ${label}`);

	const icon = open ? closeIcon : openIcon;

	const frameStyle: CSSProperties = bottom ? { maxHeight: maxExtent ?? '75%' } : { maxWidth: maxExtent ?? '90%' };

	const expansionStyle: CSSProperties = bottom
		? {
				gridTemplateRows: open ? 'minmax(0, 1fr)' : 'minmax(0, 0fr)',
			}
		: {
				width: open ? sideWidth : 0,
			};

	useLayoutEffect(() => {
		const body = bodyRef.current;

		if (open || !body) {
			return;
		}

		// A programmatic collapse must not leave focus inside content
		// which has just become inaccessible.
		if (body.contains(body.ownerDocument.activeElement)) {
			toggleRef.current?.focus({ preventScroll: true });
		}
	}, [open]);

	const toggle = (
		<div className="flex shrink-0 items-center justify-center">
			<HoverTip content={toggleLabel} placement={tipPlacements[edge]}>
				<button
					ref={toggleRef}
					type="button"
					disabled={toggleDisabled}
					aria-label={toggleLabel}
					aria-expanded={open}
					aria-controls={contentID}
					data-edge-panel-toggle
					onClick={() => {
						if (toggleDisabled) {
							return;
						}

						toggleRef.current?.focus({ preventScroll: true });
						onOpenChange(!open);
					}}
					className={[
						'btn btn-ghost btn-sm focus-visible:outline-primary',
						'bg-base-100/70 hover:bg-base-100 min-h-0 shrink-0 rounded-xl p-0 shadow-none',
						'disabled:cursor-not-allowed disabled:opacity-40',
						bottom ? 'h-9 w-14' : 'size-9',
						toggleClassName,
					].join(' ')}
				>
					<span aria-hidden="true" className="inline-flex items-center justify-center">
						{icon ?? <DefaultPanelIcon edge={edge} open={open} />}
					</span>
				</button>
			</HoverTip>
		</div>
	);

	const start = (
		<EdgePanelActionSlot edge={edge} orientation={startOrientation ?? defaultOrientation} label={startActionsLabel}>
			{startActions}
		</EdgePanelActionSlot>
	);

	const end = (
		<EdgePanelActionSlot edge={edge} orientation={endOrientation ?? defaultOrientation} label={endActionsLabel} end>
			{endActions}
		</EdgePanelActionSlot>
	);

	return (
		<div
			ref={ref}
			data-edge-panel={edge}
			data-edge-panel-mode={mode}
			data-state={open ? 'open' : 'closed'}
			style={frameStyle}
			className={[
				'app-no-drag bg-base-200 border-base-content/15 z-20 flex min-h-0 min-w-0 shrink-0 overflow-hidden',
				mode === 'overlay' ? `${overlayClasses[edge]} shadow-lg` : 'relative',
				surfaceClasses[edge],
				className,
			].join(' ')}
		>
			<div
				data-edge-panel-rail
				className={['bg-base-200 grid shrink-0 gap-1 p-1', railClasses[edge], railClassName].join(' ')}
			>
				{bottom ? start : toggle}
				{bottom ? toggle : start}
				{end}
			</div>

			<div
				style={expansionStyle}
				className={[
					'grid min-h-0 min-w-0 overflow-hidden',
					'motion-safe:duration-150 motion-safe:ease-out motion-reduce:transition-none',
					bottom
						? 'grid-cols-[minmax(0,1fr)] motion-safe:transition-[grid-template-rows]'
						: 'grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] motion-safe:transition-[width]',
				].join(' ')}
			>
				<section
					ref={bodyRef}
					id={contentID}
					aria-label={label}
					aria-hidden={!open}
					inert={!open}
					data-edge-panel-body
					className={[
						'app-scrollbar-thin min-h-0 min-w-0 overflow-auto overscroll-contain',
						open ? '' : 'pointer-events-none',
						bodyClassName,
					].join(' ')}
				>
					{children}
				</section>
			</div>
		</div>
	);
});
