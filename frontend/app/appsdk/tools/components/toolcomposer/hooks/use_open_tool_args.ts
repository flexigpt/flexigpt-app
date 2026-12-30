import { emitCustomEvent, useEvent } from '@/appsdk/app/hooks/use_event';

import type { ToolArgsTarget } from '@/appsdk/tools/spec/tool';

const OPEN_TOOL_ARGS_EVENT = 'tool-args:open';

interface Detail {
	target: ToolArgsTarget;
}

/**
 * Local Tool Composer event bridge.
 *
 * The target defaults to the supplied EventTarget. Tool Composer hosts should
 * provide a local EventTarget so one Composer cannot open another Composer's
 * Tool argument dialog.
 */
export function dispatchOpenToolArgs(target: ToolArgsTarget, eventTarget?: EventTarget | null) {
	emitCustomEvent(OPEN_TOOL_ARGS_EVENT, { target }, eventTarget);
}

export function useOpenToolArgs(handler: (target: ToolArgsTarget) => void, eventTarget?: EventTarget | null) {
	useEvent<Detail, CustomEvent<Detail>>(OPEN_TOOL_ARGS_EVENT, {
		target: eventTarget,
		handler: event => {
			handler(event.detail.target);
		},
	});
}
