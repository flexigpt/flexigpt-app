import { FiPaperclip, FiX } from 'react-icons/fi';

import type { AttachmentHandle } from '@/appsdk/contexts/attachment';
import { ATTACHMENT_MODE_LABELS } from '@/appsdk/contexts/attachment';
import { attachmentHandleKey } from '@/attachments/attachment_presentation';

interface CapturedAttachmentChipsProps {
	handles: AttachmentHandle[];
	disabled: boolean;
	onRemove: (handle: AttachmentHandle) => void;
}

/**
 * Presentation for durable Attachment-domain handles retained by a Session
 * message or continuation. This component contains no Workflow behavior.
 */
export function CapturedAttachmentChips({ handles, disabled, onRemove }: CapturedAttachmentChipsProps) {
	return handles.map(handle => {
		const label = handle.label?.trim() || 'Captured attachment';

		return (
			<div
				key={attachmentHandleKey(handle)}
				className="bg-base-200 flex shrink-0 items-center gap-2 rounded-2xl px-2 py-1 text-xs"
			>
				<FiPaperclip size={13} aria-hidden="true" />
				<span className="max-w-48 truncate">{label}</span>
				<span className="badge badge-ghost badge-xs">{ATTACHMENT_MODE_LABELS[handle.mode]}</span>
				<button
					type="button"
					className="btn btn-ghost btn-xs text-error rounded-lg px-1"
					disabled={disabled}
					aria-label={`Remove ${label}`}
					onClick={() => {
						onRemove(handle);
					}}
				>
					<FiX size={13} />
				</button>
			</div>
		);
	});
}
