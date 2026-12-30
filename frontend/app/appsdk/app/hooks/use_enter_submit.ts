import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback, useRef } from 'react';

type BoolOrGetter = boolean | (() => boolean);

interface EnterSubmitConfig {
	isBusy: BoolOrGetter;
	canSubmit: () => boolean;
	insertSoftBreak?: () => void;
	onSubmitRequest?: () => void;
}

function resolveBool(value: BoolOrGetter): boolean {
	return typeof value === 'function' ? value() : value;
}

/**
 * Shared Enter-to-submit behavior for plain and rich text composers.
 *
 * Native textarea line insertion remains available on Shift+Enter.
 * Rich text editors can provide their own soft-break implementation.
 */
export function useEnterSubmit({ isBusy, canSubmit, insertSoftBreak, onSubmitRequest }: EnterSubmitConfig) {
	const formRef = useRef<HTMLFormElement>(null);

	const onKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLElement>) => {
			if (
				event.defaultPrevented ||
				event.key !== 'Enter' ||
				event.nativeEvent.isComposing ||
				// oxlint-disable-next-line typescript/no-deprecated
				event.nativeEvent.keyCode === 229
			) {
				return;
			}

			if (event.shiftKey) {
				if (insertSoftBreak) {
					event.preventDefault();
					insertSoftBreak();
				}
				return;
			}

			event.preventDefault();

			if (event.repeat || resolveBool(isBusy) || !canSubmit()) {
				return;
			}

			if (onSubmitRequest) {
				onSubmitRequest();
				return;
			}

			formRef.current?.requestSubmit();
		},
		[canSubmit, insertSoftBreak, isBusy, onSubmitRequest]
	);

	return { formRef, onKeyDown };
}
