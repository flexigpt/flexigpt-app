import type { ReactNode } from 'react';

interface InfoGridProps {
	children: ReactNode;
	className?: string;
}

export function InfoGrid({ children, className = '' }: InfoGridProps) {
	return <dl className={`space-y-3 ${className}`}>{children}</dl>;
}
