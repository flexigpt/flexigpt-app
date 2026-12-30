import type { ToolView } from '@/appsdk/tools/spec/tool';
import type { UISelectedToolStoreChoice } from '@/appsdk/tools/spec/ui_tool';

/**
 * Editor-neutral state for one Tool selected directly in a Composer.
 *
 * A host editor can store this in Slate, CodeMirror, a plain text form, or
 * application-local state. The Tool Composer never accesses the editor.
 */
export interface ToolComposerAttachedEntry extends UISelectedToolStoreChoice {
	toolSnapshot?: ToolView;
	overrides?: {
		displayName?: string;
		description?: string;
		tags?: string[];
	};
}
