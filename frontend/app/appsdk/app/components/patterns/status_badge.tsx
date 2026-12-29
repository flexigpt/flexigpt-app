import type { ReactNode } from 'react';

type StatusTone = 'neutral' | 'success' | 'warning' | 'error' | 'info';

const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
	neutral: 'badge-neutral',
	success: 'badge-success',
	warning: 'badge-warning',
	error: 'badge-error',
	info: 'badge-info',
};

interface StatusBadgeProps {
	children: ReactNode;
	tone?: StatusTone;
	title?: string;
	className?: string;
}

export function StatusBadge({ children, tone = 'neutral', title, className = 'badge-xs text-xs' }: StatusBadgeProps) {
	return (
		<span
			className={`badge h-auto max-w-full px-2 py-1 text-center leading-tight wrap-break-word whitespace-normal ${STATUS_TONE_CLASSES[tone]} ${className}`}
			title={title}
		>
			{children}
		</span>
	);
}
