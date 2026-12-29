import { LuTriangleAlert } from 'react-icons/lu';

import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';

interface ActionDeniedAlertModalProps {
	isOpen: boolean;
	onClose: () => void;
	message: string;
	title?: string;
}

export function ActionDeniedAlertModal(props: ActionDeniedAlertModalProps) {
	return (
		<ModalConfirmDialog
			isOpen={props.isOpen}
			onClose={props.onClose}
			title={props.title ?? 'Action Not Allowed'}
			icon={<LuTriangleAlert size={16} className="text-warning" />}
			message={<p className="py-2">{props.message}</p>}
			confirmLabel="OK"
			showCancel={false}
		/>
	);
}
