import { getProviderSDKOptions } from '@/appsdk/models/spec/provider_sdk';

/**
 * Compatibility layout for legacy modal rows that still use fixed 12-column
 * markup. It makes their fixed 2/10 and 3/9 rows stack below `sm`.
 *
 * Prefer `ModalField` for new and actively refactored sections.
 */
export const MANAGEMENT_MODAL_FORM_CLASS = [
	'space-y-4',
	'[&_.grid-cols-12>.col-span-2]:col-span-12',
	'[&_.grid-cols-12>.col-span-3]:col-span-12',
	'[&_.grid-cols-12>.col-span-6]:col-span-12',
	'[&_.grid-cols-12>.col-span-9]:col-span-12',
	'[&_.grid-cols-12>.col-span-10]:col-span-12',
	'[&_.grid-cols-12>.col-span-3:empty]:hidden',
	'sm:[&_.grid-cols-12>.col-span-2]:col-span-2',
	'sm:[&_.grid-cols-12>.col-span-3]:col-span-3',
	'sm:[&_.grid-cols-12>.col-span-6]:col-span-6',
	'sm:[&_.grid-cols-12>.col-span-9]:col-span-9',
	'sm:[&_.grid-cols-12>.col-span-10]:col-span-10',
	'sm:[&_.grid-cols-12>.col-span-3:empty]:block',
].join(' ');

export function providerSDKDropdownItems(
	currentAdapter?: string
): Record<string, { isEnabled: boolean; displayName: string }> {
	const items = Object.fromEntries(
		getProviderSDKOptions().map(option => [
			option.adapter,
			{
				isEnabled: true,
				displayName: option.displayName,
			},
		])
	) as Record<string, { isEnabled: boolean; displayName: string }>;

	if (currentAdapter && !Object.hasOwn(items, currentAdapter)) {
		items[currentAdapter] = {
			isEnabled: false,
			displayName: 'Unsupported compatibility mode',
		};
	}

	return items;
}

export function makeUniqueLogicalName(seed: string, existingNames: Iterable<string>, fallback: string): string {
	const normalized = seed
		.trim()
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, '-')
		.replaceAll(/^-+|-+$/g, '');

	let base = normalized || fallback;
	if (!/^[a-z]/.test(base)) {
		base = `${fallback}-${base}`;
	}

	base = base.slice(0, 120).replaceAll(/-+$/g, '') || fallback;

	const existing = new Set([...existingNames].map(name => name.toLowerCase()));
	let candidate = base;
	let suffix = 2;

	while (existing.has(candidate.toLowerCase())) {
		const suffixText = `-${suffix}`;
		candidate = `${base.slice(0, 128 - suffixText.length)}${suffixText}`;
		suffix += 1;
	}

	return candidate;
}

export function displayModelName(displayName?: string, fallback = 'Model'): string {
	return displayName?.trim() || fallback;
}
