export type ManagementWidth = 'standard' | 'wide';

export const MANAGEMENT_WIDTH_CLASSES: Record<ManagementWidth, string> = {
	standard: 'w-[calc(100%-1rem)] max-w-5xl',
	wide: 'w-[calc(100%-1rem)] max-w-7xl',
};
