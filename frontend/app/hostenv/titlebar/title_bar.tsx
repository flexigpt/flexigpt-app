import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FiCopy, FiMaximize2, FiMenu, FiMinus, FiX } from 'react-icons/fi';

import { Link } from 'react-router';

import { backendAPI } from '@/apis/backendapi';

import { SettingsMenu } from '@/hostenv/settings/settings_menu';
import { useTitleBarSlots } from '@/hostenv/titlebar/title_bar_slots';

export const HAMBURGER_WIDTH = 'w-20';

interface TitleBarProps {
	onToggleDrawer?: () => void;
	drawerOpen?: boolean;
	drawerId?: string;
}

export function TitleBar({ onToggleDrawer, drawerOpen, drawerId }: TitleBarProps) {
	const slots = useTitleBarSlots();

	const [version, setVersion] = useState('');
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

		const measureCenter = () => {
			const gap = Number(window.getComputedStyle(titleBar).columnGap) || 0;
			const sideWidth = Math.max(left.getBoundingClientRect().width, right.getBoundingClientRect().width);
			setCenterWidth(Math.max(0, titleBar.clientWidth - 2 * (sideWidth + gap)));
		};

		measureCenter();
		const observer = new ResizeObserver(measureCenter);
		observer.observe(titleBar);
		observer.observe(left);
		observer.observe(right);

		return () => {
			observer.disconnect();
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
				const v = await backendAPI.getAppVersion();
				if (!cancelled) {
					setVersion(v ?? '');
				}
			} catch {
				// ignore
			}
		})();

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
			<div ref={leftRef} className={`app-drag flex h-full min-w-0 items-center gap-2 ${onToggleDrawer ? '' : 'pl-2'}`}>
				{onToggleDrawer && (
					<button
						type="button"
						className={`${HAMBURGER_WIDTH} app-no-drag group focus-visible:outline-primary flex h-full shrink-0 items-center justify-center rounded-none border-0 p-0 focus-visible:outline focus-visible:-outline-offset-2 ${
							drawerOpen
								? 'bg-base-300 text-primary'
								: 'text-base-content hover:bg-base-content/10 hover:text-primary bg-transparent'
						}`}
						onClick={onToggleDrawer}
						aria-expanded={drawerOpen}
						aria-controls={drawerId}
						aria-label={drawerOpen ? 'Hide navigation' : 'Show navigation'}
						title={drawerOpen ? 'Hide navigation' : 'Show navigation'}
					>
						<FiMenu
							size={20}
							aria-hidden="true"
							className="opacity-80 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
						/>
					</button>
				)}

				<Link
					to="/"
					className="app-no-drag text-base-content hover:bg-base-content/10 hover:text-primary focus-visible:text-primary focus-visible:outline-primary flex h-7 min-w-0 items-center gap-2 rounded-md px-2 transition-colors focus-visible:outline focus-visible:-outline-offset-2"
					aria-label="Go to FlexiGPT home"
					title="Go to home"
				>
					<img src="/icon.png" alt="" className="size-5 shrink-0" />
					<div className="min-w-0 truncate text-xs">
						<span className="opacity-70">FlexiGPT</span>
						{version ? <span className="ml-2 opacity-70">{version}</span> : null}
					</div>
				</Link>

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
						<FiMinus size={14} />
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
						{isMax ? <FiCopy size={14} /> : <FiMaximize2 size={14} />}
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
						<FiX size={14} />
					</button>
				</div>
			</div>
		</div>
	);
}
