import type { ToolArgsTarget } from '@/appsdk/tools/spec/tool';

import { emitCustomEvent, useEvent } from '@/chats/composer/tools/use_event';

const OPEN_TOOL_ARGS_EVENT = 'tool-args:open';
interface Detail {
	target: ToolArgsTarget;
}

export function dispatchOpenToolArgs(target: ToolArgsTarget, eventTarget?: EventTarget | null) {
	emitCustomEvent(OPEN_TOOL_ARGS_EVENT, { target }, eventTarget);
}

export function useOpenToolArgs(handler: (target: ToolArgsTarget) => void, eventTarget?: EventTarget | null) {
	useEvent<Detail, CustomEvent<Detail>>(OPEN_TOOL_ARGS_EVENT, {
		target: eventTarget,
		handler: ev => {
			handler(ev.detail.target);
		},
	});
}
