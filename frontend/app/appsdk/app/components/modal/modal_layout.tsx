import type { ReactNode } from 'react';

import type { ModalDialogProps } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';

type ModalLayoutWidth = 'confirmation' | 'compact' | 'standard' | 'form' | 'wide';

const WIDTH_CLASSES: Record<ModalLayoutWidth, string> = {
	confirmation: 'max-w-md',
	compact: 'max-w-xl',
	standard: 'max-w-3xl',
	form: 'max-w-4xl',
	wide: 'max-w-6xl',
};

interface ModalPanelLayoutProps {
	children: ReactNode;
	width?: ModalLayoutWidth;
	className?: string;
}

/**
 * One height, width scale, and scroll contract for dialogs.
 * Header and footer are direct children; ModalBodyLayout scrolls.
 */
export function ModalPanelLayout({ children, width = 'standard', className = '' }: ModalPanelLayoutProps) {
	return (
		<div
			className={`modal-box bg-base-200 flex max-h-[calc(100dvh-1rem)] w-11/12 ${WIDTH_CLASSES[width]} min-h-0 flex-col overflow-hidden rounded-2xl p-0 ${className}`}
		>
			{children}
		</div>
	);
}

export function ModalBodyLayout({ children, className = '' }: { children: ReactNode; className?: string }) {
	return (
		<div
			className={`app-scrollbar-thin bg-base-100 min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-6 ${className}`}
		>
			{children}
		</div>
	);
}

interface ModalDialogLayoutProps extends Omit<ModalDialogProps, 'children'> {
	children: ModalDialogProps['children'];
	allowBackdropClose?: boolean;
}

/**
 * Read-only detail dialogs omit `blockCancel`, so Escape and the backdrop
 * close them. Editors use `blockCancel`, keep a visible header close control
 * and explicit footer actions, and never dismiss from a backdrop click.
 * Busy dialogs also disable backdrop dismissal.
 */
export function ModalDialogLayout({
	children,
	allowBackdropClose = true,
	blockCancel = false,
	isBusy = false,
	...dialogProps
}: ModalDialogLayoutProps) {
	const backdropEnabled = allowBackdropClose && !blockCancel && !isBusy;

	if (typeof children === 'function') {
		return (
			<ModalDialog {...dialogProps} blockCancel={blockCancel} isBusy={isBusy}>
				{controller => (
					<>
						{children(controller)}
						<ModalBackdrop enabled={backdropEnabled} />
					</>
				)}
			</ModalDialog>
		);
	}
	return (
		<ModalDialog {...dialogProps} blockCancel={blockCancel} isBusy={isBusy}>
			{children}
			<ModalBackdrop enabled={backdropEnabled} />
		</ModalDialog>
	);
}
