import { LuMenu } from 'react-icons/lu';

import { Popover, PopoverDisclosure, usePopoverStore } from '@ariakit/react';
import { NavLink } from 'react-router';

import { navigationGroups } from '@/hostenv/titlebar/navigation';

export function NavigationMenu() {
	const popover = usePopoverStore({ placement: 'bottom-start' });

	return (
		<div className="px-1">
			<PopoverDisclosure
				store={popover}
				type="button"
				className="app-no-drag group focus-visible:outline-primary text-base-content hover:bg-base-content/10 aria-expanded:bg-base-300 flex h-full w-8 shrink-0 items-center justify-center rounded-none border-0 bg-transparent p-0 opacity-80 transition hover:opacity-100 focus-visible:outline focus-visible:-outline-offset-2 aria-expanded:opacity-100"
				aria-label="Navigation menu"
				title="Navigation"
			>
				<LuMenu size={16} aria-hidden="true" />
			</PopoverDisclosure>

			<Popover
				store={popover}
				portal
				modal={false}
				gutter={6}
				hideOnInteractOutside
				unmountOnHide
				className="app-no-drag app-scrollbar-thin bg-base-100 text-base-content border-base-300 z-50 max-h-[calc(100dvh-3rem)] w-56 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border p-2 shadow-xl outline-none"
				aria-label="Main navigation"
			>
				<nav aria-label="Main navigation">
					{navigationGroups.map((group, index) => (
						<div key={group.id}>
							{index > 0 ? <hr className="border-base-300 my-2 border-t" /> : null}

							<ul className="list-none space-y-1">
								{group.items.map(({ to, label, icon: Icon }) => (
									<li key={to}>
										<NavLink
											to={to}
											onClick={() => {
												popover.hide();
											}}
											className={({ isActive }) =>
												`focus-visible:outline-primary flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline focus-visible:-outline-offset-2 ${
													isActive ? 'bg-base-200' : 'hover:bg-base-200'
												}`
											}
										>
											<Icon size={18} aria-hidden="true" className="shrink-0 opacity-80" />
											<span>{label}</span>
										</NavLink>
									</li>
								))}
							</ul>
						</div>
					))}
				</nav>
			</Popover>
		</div>
	);
}
