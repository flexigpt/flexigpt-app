import type { AttachmentsDroppedPayload } from '@/appsdk/spec/contexts/attachment';

import { setNoTargetHandler, startListener } from '@/apis/contexts/attachmentsdrop';

/**
 * Provides host-shell attachment-drop listener lifecycle operations.
 */
interface IAttachmentsDropHostAPI {
	startListener(): () => void;

	setNoTargetHandler(listener: ((payload: AttachmentsDroppedPayload) => void) | null): void;
}

export const attachmentsDropHostAPI: IAttachmentsDropHostAPI = {
	startListener: startListener,
	setNoTargetHandler: setNoTargetHandler,
};
