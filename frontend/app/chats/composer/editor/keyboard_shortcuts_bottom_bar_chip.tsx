import { useMemo } from 'react';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
	actionTriggerMenuMetaClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { ShortcutConfig } from '@/chats/lib/keyboard_shortcuts';
import { buildShortcutDisplay } from '@/chats/lib/keyboard_shortcuts';
import { workflowSessionLabels } from '@/chats/workflowsession/conversation_labels';

interface KeyboardShortcutsMenuProps {
	shortcutConfig: ShortcutConfig;
}

export function KeyboardShortcutsMenu({ shortcutConfig }: KeyboardShortcutsMenuProps) {
	const shortcutsMenu = useMenuStore({ placement: 'top-end', focusLoop: true });
	const shortcutsOpen = useStoreState(shortcutsMenu, 'open');

	const shortcutItems = useMemo(
		() =>
			buildShortcutDisplay(shortcutConfig, {
				newChat: workflowSessionLabels.new,
				closeChat: workflowSessionLabels.close,
				nextChat: workflowSessionLabels.next,
				previousChat: workflowSessionLabels.previous,
				focusSearch: workflowSessionLabels.search,
				focusInput: workflowSessionLabels.focusComposer,
			}),
		[shortcutConfig]
	);
	const chatShortcuts = shortcutItems.filter(item => item.group === 'Chat');
	const composerShortcuts = shortcutItems.filter(item => item.group === 'Composer');

	return (
		<div>
			<HoverTip content="Keyboard shortcuts" placement="top">
				<MenuButton
					store={shortcutsMenu}
					className={`${actionTriggerChipButtonClasses} ${shortcutsOpen ? 'border-base-300 bg-base-300/60' : ''}`}
					aria-label="Keyboard shortcuts"
				>
					<ActionTriggerChipContent label="Shortcuts" open={shortcutsOpen} labelClassName="text-xs font-normal" />
				</MenuButton>
			</HoverTip>

			<ActionTriggerMenu store={shortcutsMenu}>
				<ActionTriggerMenuHeader>
					<div className={actionTriggerMenuHeaderRowClasses}>
						<div className="min-w-0 flex-1 truncate text-xs font-semibold">Keyboard shortcuts</div>
						<span className={actionTriggerMenuMetaClasses}>{shortcutItems.length} available</span>
					</div>
				</ActionTriggerMenuHeader>

				<ActionTriggerMenuBody>
					{shortcutItems.length === 0 ? (
						<div className="border-base-300/70 bg-base-200/40 text-base-content/60 rounded-xl border border-dashed p-2 text-xs">
							No keyboard shortcuts are currently available.
						</div>
					) : null}

					{chatShortcuts.length > 0 && (
						<>
							<div className="app-text-neutral/70 px-3 pt-2 pb-1 text-xs tracking-wide uppercase">
								{workflowSessionLabels.shortcuts}
							</div>
							{chatShortcuts.map(item => (
								<MenuItem key={item.action} hideOnClick={false} className={actionTriggerMenuItemClasses}>
									<span className="flex-1 text-left">{item.label}</span>
									<span className="app-text-neutral ml-auto w-30 text-left text-xs whitespace-nowrap">{item.keys}</span>
								</MenuItem>
							))}
						</>
					)}

					{composerShortcuts.length > 0 && (
						<>
							{chatShortcuts.length > 0 && <div className="border-base-200 mx-2 mt-1 border-t" />}
							<div className="app-text-neutral/70 px-3 pt-2 pb-1 text-xs tracking-wide uppercase">
								Composer shortcuts
							</div>
							{composerShortcuts.map(item => (
								<MenuItem key={item.action} hideOnClick={false} className={actionTriggerMenuItemClasses}>
									<span className="flex-1 text-left">{item.label}</span>
									<span className="app-text-neutral ml-auto w-30 text-left text-xs whitespace-nowrap">{item.keys}</span>
								</MenuItem>
							))}
						</>
					)}
				</ActionTriggerMenuBody>
			</ActionTriggerMenu>
		</div>
	);
}
