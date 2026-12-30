import { LuCheck, LuShapes } from 'react-icons/lu';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerCurrentSettingPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { DiagramFormat } from '@/diagrams/spec';
import { FORMAT_DEFINITIONS } from '@/diagrams/lib/formats';
import { DIAGRAM_FORMATS } from '@/diagrams/spec';

interface FormatPickerProps {
	format: DiagramFormat;
	targetFormat?: DiagramFormat;
	hasSource: boolean;
	disabled?: boolean;
	onChange: (format: DiagramFormat) => void;
}

export function DiagramFormatPicker({
	format,
	targetFormat,
	hasSource,
	disabled = false,
	onChange,
}: FormatPickerProps) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const open = useStoreState(menu, 'open');

	const selected = targetFormat ?? format;
	const converting = hasSource && selected !== format;

	const label = converting ? `Convert to ${FORMAT_DEFINITIONS[selected].label}` : FORMAT_DEFINITIONS[selected].label;

	return (
		<div className="relative shrink-0">
			<HoverTip content="Choose the diagram output format" placement="top">
				<MenuButton
					store={menu}
					disabled={disabled}
					className={`${actionTriggerChipButtonClasses} ${converting ? 'border-secondary/50 bg-secondary/10' : ''}`}
					aria-label={`Diagram format: ${label}`}
				>
					<ActionTriggerChipContent
						icon={<LuShapes size={14} />}
						label={label}
						open={open}
						labelClassName="min-w-0 truncate text-xs font-normal"
					/>
				</MenuButton>
			</HoverTip>

			<ActionTriggerMenu store={menu}>
				<ActionTriggerMenuHeader>
					<div className={actionTriggerMenuHeaderRowClasses}>
						<span className="text-xs font-semibold">Diagram format</span>
					</div>

					<p className="text-base-content/60 text-xs">
						{hasSource
							? 'Selecting another format prepares a conversion. Send to create a new version.'
							: 'Choose the format for the first diagram.'}
					</p>
				</ActionTriggerMenuHeader>

				<ActionTriggerMenuBody>
					{DIAGRAM_FORMATS.map(candidate => (
						<MenuItem
							key={candidate}
							store={menu}
							disabled={disabled}
							className={`${actionTriggerMenuItemClasses} justify-between`}
							onClick={() => {
								onChange(candidate);
								menu.hide();
							}}
						>
							<span>
								{hasSource && candidate !== format ? 'Convert to ' : ''}
								{FORMAT_DEFINITIONS[candidate].label}
							</span>

							{candidate === selected ? <LuCheck size={14} /> : null}
						</MenuItem>
					))}
				</ActionTriggerMenuBody>

				<ComposerCurrentSettingPanel
					label="Current source"
					value={FORMAT_DEFINITIONS[format].label}
					isDefault={!converting}
					onUseDefault={() => {
						onChange(format);
						menu.hide();
					}}
					useDefaultLabel="Cancel conversion"
					help="Changing the output format does not rewrite the working source."
				/>
			</ActionTriggerMenu>
		</div>
	);
}
