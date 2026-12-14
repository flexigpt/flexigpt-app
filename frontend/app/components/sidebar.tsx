import type { ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import {
	FiBookOpen,
	FiFilePlus,
	FiFolderPlus,
	FiLayers,
	FiMessageSquare,
	FiServer,
	FiSliders,
	FiTool,
} from 'react-icons/fi';

import { NavLink } from 'react-router';

import { installDropGuard } from '@/lib/dropblocker';

import { HAMBURGER_WIDTH, TitleBar } from '@/components/title_bar';

const SIDEBAR_STORAGE_KEY = 'flexigpt.sidebar.open';

const navigationGroups = [
	{
		id: 'primary',
		items: [{ to: '/chats/', label: 'Chats', icon: FiMessageSquare }],
	},
	{
		id: 'secondary',
		items: [
			{ to: '/agents/', label: 'Agents', icon: FiLayers },
			{ to: '/workspaces/', label: 'Workspaces', icon: FiFolderPlus },
			{ to: '/skills/', label: 'Skills', icon: FiFilePlus },
			{ to: '/mcpservers/', label: 'MCPs', icon: FiServer },
			{ to: '/tools/', label: 'Tools', icon: FiTool },
			{ to: '/models/', label: 'Models', icon: FiSliders },
			{ to: '/docs/', label: 'Docs', icon: FiBookOpen },
		],
	},
];

interface SidebarProps {
	children: ReactNode;
}

export function Sidebar({ children }: SidebarProps) {
	const [drawerOpen, setDrawerOpen] = useState(() => {
		try {
			return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) !== 'false';
		} catch {
			// Keep navigation usable when WebView storage is unavailable.
			return true;
		}
	});
	const drawerId = useId();
	const toggle = () => {
		setDrawerOpen(open => !open);
	};

	const dropRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		try {
			window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(drawerOpen));
		} catch {
			// Keep the in-memory state if storage is unavailable.
		}
	}, [drawerOpen]);

	useEffect(() => {
		if (!dropRef.current) {
			return;
		}

		// Ideally installDropGuard returns a cleanup function:
		const cleanup = installDropGuard(dropRef.current);
		return cleanup;
	}, []);

	return (
		<div className="flex h-screen min-h-0 flex-col overflow-hidden">
			<TitleBar onToggleDrawer={toggle} drawerOpen={drawerOpen} drawerId={drawerId} />
			<div className="flex min-h-0 flex-1 overflow-hidden">
				<nav
					id={drawerId}
					aria-label="Main navigation"
					className={`bg-base-300 text-base-content ${HAMBURGER_WIDTH} shrink-0 flex-col justify-between gap-4 overflow-y-auto px-1 pt-12 pb-2 ${
						drawerOpen ? 'flex' : 'hidden'
					}`}
				>
					{navigationGroups.map(group => (
						<ul key={group.id} className="flex shrink-0 flex-col gap-1">
							{group.items.map(({ to, label, icon: Icon }) => (
								<li key={to}>
									<NavLink
										to={to}
										className={({ isActive }) =>
											`hover:bg-base-200 flex w-full flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 ${
												isActive ? 'bg-base-100 text-primary' : ''
											}`
										}
									>
										<Icon size={26} aria-hidden="true" className="shrink-0" />
										<span className="text-[11px] leading-tight">{label}</span>
									</NavLink>
								</li>
							))}
						</ul>
					))}
				</nav>
				<div ref={dropRef} className="min-h-0 min-w-0 flex-1 overflow-hidden">
					{children}
				</div>
			</div>
		</div>
	);
}
