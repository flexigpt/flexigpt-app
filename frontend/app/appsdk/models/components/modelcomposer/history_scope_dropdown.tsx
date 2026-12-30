import { useMemo, useState } from 'react';

import { Dropdown } from '@/appsdk/app/components/patterns/dropdown';

import type { IncludePreviousMessages } from '@/appsdk/models/spec/model';

interface PreviousMessagesDropdownProps {
	value: IncludePreviousMessages;
	setValue: (value: IncludePreviousMessages) => void;
}

const OPTIONS: IncludePreviousMessages[] = [1, 2, 3, 0, 'all'];

function valueToKey(value: IncludePreviousMessages): string {
	return value === 'all' ? 'all' : String(value);
}

function displayButtonValue(value: IncludePreviousMessages): string {
	if (value === 'all') {
		return 'All';
	}
	if (value === 0) {
		return 'Current';
	}
	return `${value} turn${value === 1 ? '' : 's'}`;
}

function displayOptionLabel(value: IncludePreviousMessages): string {
	if (value === 'all') {
		return 'All previous user turns';
	}
	if (value === 0) {
		return 'Current user turn only';
	}
	return `${value} previous user turn${value === 1 ? '' : 's'}`;
}

export function PreviousMessagesDropdown({ value, setValue }: PreviousMessagesDropdownProps) {
	return <PreviousMessagesDropdownContent key={valueToKey(value)} value={value} setValue={setValue} />;
}

function PreviousMessagesDropdownContent({ value, setValue }: PreviousMessagesDropdownProps) {
	const [customError, setCustomError] = useState<string | null>(null);
	const [customValue, setCustomValue] = useState(value === 'all' ? '' : String(value));
	const selectedKey = valueToKey(value);
	const orderedKeys = useMemo(() => {
		const keys = OPTIONS.map(k => {
			return valueToKey(k);
		});
		return keys.includes(selectedKey) ? keys : [...keys, selectedKey];
	}, [selectedKey]);
	const dropdownItems = useMemo(
		() =>
			Object.fromEntries(
				orderedKeys.map(key => {
					const option = key === 'all' ? 'all' : Number(key);
					return [
						key,
						{
							isEnabled: true,
							displayName: displayOptionLabel(option),
						},
					];
				})
			),
		[orderedKeys]
	);

	const commitCustomValue = (rawValue: string) => {
		const trimmed = rawValue.trim();
		if (!trimmed) {
			setCustomError(null);
			return false;
		}

		if (!/^\d+$/.test(trimmed)) {
			setCustomError('Enter a whole number of previous user turns.');
			return false;
		}

		const nextValue = Number(trimmed);
		if (!Number.isSafeInteger(nextValue)) {
			setCustomError('Enter a safe whole number of previous user turns.');
			return false;
		}

		setValue(nextValue);
		setCustomError(null);
		return true;
	};

	return (
		<div className="grid grid-cols-12 items-start gap-2">
			<label htmlFor="previous-message-history" className="label col-span-4">
				<span className="text-sm">History</span>
			</label>
			<div className="col-span-8 space-y-2">
				<Dropdown<string>
					dropdownItems={dropdownItems}
					orderedKeys={orderedKeys}
					selectedKey={selectedKey}
					onChange={key => {
						setCustomError(null);
						setValue(key === 'all' ? 'all' : Number(key));
					}}
					filterDisabled={false}
					inlineMenu
					title="Choose conversation history"
					getDisplayName={key => dropdownItems[key]?.displayName ?? displayButtonValue(value)}
				/>

				<div>
					<label htmlFor="previous-message-history" className="text-base-content/70 block text-xs">
						Custom number of previous user turns
					</label>
					<input
						id="previous-message-history"
						data-disable-app-shortcuts="true"
						type="text"
						inputMode="numeric"
						autoComplete="off"
						className={`input mt-1 w-full rounded-xl ${customError ? 'input-error' : ''}`}
						value={customValue}
						placeholder="For example: 4"
						spellCheck={false}
						aria-invalid={customError ? 'true' : undefined}
						onChange={event => {
							setCustomValue(event.currentTarget.value);
							setCustomError(null);
						}}
						onBlur={event => {
							commitCustomValue(event.currentTarget.value);
						}}
					/>
					{customError ? (
						<div role="alert" className="text-error mt-1 text-xs">
							{customError}
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
}
