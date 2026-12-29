import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LuChevronRight, LuCopy, LuMaximize2, LuMinus, LuX } from 'react-icons/lu';

import { Link, useLocation } from 'react-router';

import { backendAPI } from '@/apis/backendapi';

import { SettingsMenu } from '@/hostenv/settings/settings_menu';
import { getNavigationPage } from '@/hostenv/titlebar/navigation';
import { NavigationMenu } from '@/hostenv/titlebar/navigation_menu';
import { useTitleBarSlots } from '@/hostenv/titlebar/title_bar_slots';

export function TitleBar() {
	const slots = useTitleBarSlots();
	const location = useLocation();
	const activePage = getNavigationPage(location.pathname);
	const ActivePageIcon = activePage?.icon;

	const [isMax, setIsMax] = useState(false);
	const [isTogglingMax, setIsTogglingMax] = useState(false);
	const [centerWidth, setCenterWidth] = useState(0);
	const titleBarRef = useRef<HTMLDivElement | null>(null);
	const leftRef = useRef<HTMLDivElement | null>(null);
	const rightRef = useRef<HTMLDivElement | null>(null);

	useLayoutEffect(() => {
		const titleBar = titleBarRef.current;
		const left = leftRef.current;
		const right = rightRef.current;
		if (!titleBar || !left || !right) {
			return;
		}

		let frame: number | undefined;

		const measureCenter = () => {
			const gap = Number(window.getComputedStyle(titleBar).columnGap) || 0;
			const sideWidth = Math.max(left.getBoundingClientRect().width, right.getBoundingClientRect().width);
			const nextWidth = Math.max(0, Math.floor(titleBar.clientWidth - 2 * (sideWidth + gap)));

			setCenterWidth(previous => (previous === nextWidth ? previous : nextWidth));
		};

		const scheduleMeasurement = () => {
			if (frame !== undefined) {
				return;
			}

			frame = window.requestAnimationFrame(() => {
				frame = undefined;
				measureCenter();
			});
		};

		measureCenter();

		if (typeof ResizeObserver === 'undefined') {
			return;
		}

		const observer = new ResizeObserver(scheduleMeasurement);
		observer.observe(titleBar);
		observer.observe(left);
		observer.observe(right);

		return () => {
			observer.disconnect();
			if (frame !== undefined) {
				window.cancelAnimationFrame(frame);
			}
		};
	}, []);

	const syncMaxState = useCallback(async () => {
		try {
			const m = await backendAPI.isAppWindowMaximised();
			setIsMax(m);
		} catch {
			// ignore
		}
	}, []);

	useEffect(() => {
		let cancelled = false;

		void (async () => {
			try {
				const m = await backendAPI.isAppWindowMaximised();
				if (!cancelled) {
					setIsMax(m);
				}
			} catch {
				// ignore
			}
		})();

		// If the user maximises/restores via OS gestures/shortcuts,
		// at least re-sync when the app regains focus.
		const onFocus = () => {
			void syncMaxState();
		};
		window.addEventListener('focus', onFocus);

		return () => {
			cancelled = true;
			window.removeEventListener('focus', onFocus);
		};
	}, [syncMaxState]);

	const toggleMaximise = useCallback(() => {
		if (isTogglingMax) {
			return;
		}
		setIsTogglingMax(true);
		try {
			backendAPI.appWindowToggleMaximise();
			setTimeout(() => {
				void syncMaxState();
			}, 100);
			// Always re-read actual window state (avoid inverted icon)
		} finally {
			setIsTogglingMax(false);
		}
	}, [isTogglingMax, syncMaxState]);

	return (
		<div
			ref={titleBarRef}
			className="app-drag bg-base-200 border-base-300 relative z-20 flex h-8 w-full shrink-0 items-center justify-between gap-2 border-b py-0"
			onDoubleClick={e => {
				// Don’t toggle when double-clicking on interactive elements
				const t = e.target as HTMLElement;
				if (t.closest('.app-no-drag')) {
					return;
				}
				toggleMaximise();
			}}
		>
			{/* LEFT */}
			<div ref={leftRef} className="app-drag flex h-full min-w-0 items-center gap-0">
				<NavigationMenu />
				<Link
					to="/"
					className="app-no-drag focus-visible:outline-primary text-base-content hover:bg-base-content/10 flex shrink-0 items-center gap-1 rounded-md px-1 transition-colors focus-visible:outline focus-visible:-outline-offset-2"
					aria-label="Go to FlexiGPT home"
					title="Go to home"
				>
					<img src="/icon.png" alt="" className="size-4 shrink-0" />
					<span className="text-xs">Home</span>
				</Link>

				{activePage && ActivePageIcon ? (
					<>
						<LuChevronRight size={14} aria-hidden="true" className="text-base-content/50 shrink-0 p-0" />
						<div className="app-no-drag flex min-w-0 items-center gap-1 px-1 text-xs" title={activePage.label}>
							<ActivePageIcon size={14} aria-hidden="true" className="shrink-0 opacity-80" />
							<span className="truncate">{activePage.label}</span>
						</div>
					</>
				) : null}

				{slots.left ? <div className="app-no-drag min-w-0">{slots.left}</div> : null}
			</div>

			{/* CENTER */}
			<div
				className="app-drag absolute inset-0 mx-auto flex min-w-0 items-center justify-center"
				style={{
					width: centerWidth,
					visibility: centerWidth > 0 ? 'visible' : 'hidden',
				}}
			>
				{slots.center ? (
					<div className="app-no-drag flex w-full min-w-0 items-center justify-center *:min-w-0">{slots.center}</div>
				) : null}
			</div>

			{/* RIGHT */}
			<div ref={rightRef} className="app-drag flex shrink-0 items-center gap-2 pr-2">
				{slots.right ? <div className="app-no-drag">{slots.right}</div> : null}

				<div className="app-no-drag flex shrink-0 items-center gap-1">
					<SettingsMenu />

					<button
						type="button"
						className="btn btn-ghost btn-xs btn-circle shrink-0 p-0 opacity-80 hover:opacity-100"
						onClick={() => {
							backendAPI.appWindowMinimise();
						}}
						aria-label="Minimise"
						title="Minimise"
					>
						<LuMinus size={14} />
					</button>

					<button
						type="button"
						className="btn btn-ghost btn-xs btn-circle shrink-0 p-0 opacity-80 hover:opacity-100"
						disabled={isTogglingMax}
						onClick={() => {
							toggleMaximise();
						}}
						aria-label={isMax ? 'Restore' : 'Maximise'}
						title={isMax ? 'Restore' : 'Maximise'}
					>
						{isMax ? <LuCopy size={14} /> : <LuMaximize2 size={14} />}
					</button>

					<button
						type="button"
						className="btn btn-ghost btn-xs btn-circle hover:btn-error shrink-0 p-0 opacity-80 hover:opacity-100"
						onClick={() => {
							backendAPI.appQuit();
						}}
						aria-label="Close"
						title="Close"
					>
						<LuX size={14} />
					</button>
				</div>
			</div>
		</div>
	);
}
