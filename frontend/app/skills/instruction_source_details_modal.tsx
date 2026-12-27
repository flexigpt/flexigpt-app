import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';

import { ManagementArtifactSource } from '@/managementsdk/app/components/managementui/management_artifact_source';

export interface InstructionSourceDetails {
	displayName: string;
	sourceLabel: string;
	text: string;
}

interface InstructionSourceDetailsModalProps {
	isOpen: boolean;
	source: InstructionSourceDetails | null;
	onClose: () => void;
}

export function InstructionSourceDetailsModal({ isOpen, source, onClose }: InstructionSourceDetailsModalProps) {
	if (!isOpen || !source) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen={isOpen} onClose={onClose}>
			<ModalPanelLayout width="compact">
				<ModalHeader title={source.displayName} description={source.sourceLabel} onClose={onClose} />

				<ModalBodyLayout>
					<ManagementArtifactSource
						label="instruction text"
						prefetched={{
							data: source,
							text: source.text || '(The selected source is empty.)',
							fileName: 'instructions.md',
							extension: 'md',
						}}
						load={async () => ({
							data: source,
							text: source.text || '(The selected source is empty.)',
							fileName: 'instructions.md',
							extension: 'md',
						})}
					/>
				</ModalBodyLayout>

				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose}>
						Close
					</button>
				</ModalActions>
			</ModalPanelLayout>
		</ModalDialogLayout>
	);
}
