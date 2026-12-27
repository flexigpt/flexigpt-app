import type { ReactNode } from 'react';

import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { useModalDialogController } from '@/appsdk/app/components/modal/use_dialog_controller';

interface ManagementDetailsModalProps {
	isOpen: boolean;
	onClose: () => void;
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
	modalKey: string;
	width?: 'standard' | 'wide';
	height?: 'standard' | 'tall';
	closeLabel?: string;
	allowBackdropClose?: boolean;
}

function ManagementDetailsModalContent({
	title,
	description,
	children,
	width = 'standard',
	height = 'standard',
	closeLabel = 'Close',
}: Omit<ManagementDetailsModalProps, 'isOpen' | 'modalKey' | 'onClose' | 'allowBackdropClose'>) {
	const { requestClose } = useModalDialogController();

	return (
		<ModalPanelLayout width={width} className={height === 'tall' ? 'max-h-[calc(100dvh-1rem)]' : ''}>
			<ModalHeader
				title={title}
				description={description}
				onClose={() => {
					requestClose();
				}}
			/>

			<ModalBodyLayout>{children}</ModalBodyLayout>

			<ModalActions>
				<button
					type="button"
					className="btn bg-base-300 rounded-xl"
					onClick={() => {
						requestClose();
					}}
				>
					{closeLabel}
				</button>
			</ModalActions>
		</ModalPanelLayout>
	);
}

export function ManagementDetailsModal({
	isOpen,
	onClose,
	title,
	description,
	children,
	modalKey,
	width,
	height,
	closeLabel,
	allowBackdropClose,
}: ManagementDetailsModalProps) {
	if (!isOpen) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen={isOpen} onClose={onClose} allowBackdropClose={allowBackdropClose}>
			<ManagementDetailsModalContent
				key={modalKey}
				title={title}
				description={description}
				width={width}
				height={height}
				closeLabel={closeLabel}
			>
				{children}
			</ManagementDetailsModalContent>
		</ModalDialogLayout>
	);
}
