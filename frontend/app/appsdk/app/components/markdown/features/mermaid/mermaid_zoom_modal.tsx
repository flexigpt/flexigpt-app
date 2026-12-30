import type { CSSProperties } from 'react';

import { useIsDarkTheme } from '@/appsdk/app/hooks/use_host_theme';
import { ModalDialogLayout } from '@/appsdk/app/components/modal/modal_layout';
import { useModalDialogController } from '@/appsdk/app/components/modal/use_dialog_controller';
import { InteractiveSvgViewport } from '@/appsdk/app/components/svg/interactive_svg_viewport';

interface MermaidZoomModalProps {
	isOpen: boolean;
	onClose: () => void;
	imageSrc: string;
	surfaceStyle?: CSSProperties;
}

function MermaidZoomModalContent({ imageSrc, surfaceStyle }: Omit<MermaidZoomModalProps, 'isOpen' | 'onClose'>) {
	const { requestClose } = useModalDialogController();
	const dark = useIsDarkTheme();

	const theme =
		surfaceStyle?.colorScheme === 'dark'
			? 'dark'
			: surfaceStyle?.colorScheme === 'light'
				? 'light'
				: dark
					? 'dark'
					: 'light';

	return (
		<div
			className="modal-box app-bg-mermaid h-[90dvh] max-h-[90dvh] w-[90vw] max-w-[90vw] overflow-hidden rounded-2xl p-0"
			style={surfaceStyle}
		>
			<InteractiveSvgViewport
				imageSrc={imageSrc}
				theme={theme}
				label="Mermaid diagram"
				filePrefix="diagram"
				allowExpand={false}
				onClose={() => {
					requestClose();
				}}
			/>
		</div>
	);
}

export function MermaidZoomModal(props: MermaidZoomModalProps) {
	if (!props.isOpen) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen onClose={props.onClose} aria-label="Enlarged Mermaid diagram" data-local-shortcuts="true">
			<MermaidZoomModalContent imageSrc={props.imageSrc} surfaceStyle={props.surfaceStyle} />
		</ModalDialogLayout>
	);
}
