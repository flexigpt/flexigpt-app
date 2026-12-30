/**
 * Internal frontend catalog invalidation channel.
 *
 * It carries no Workspace management operation. Management code publishes a
 * completed catalog change, while Composer code reloads through IWorkspaceAppAPI.
 */
export interface WorkspaceCatalogChange {
	rootID: string;
	resetSelections: boolean;
}

type WorkspaceCatalogListener = (change: WorkspaceCatalogChange) => void;

const listeners = new Set<WorkspaceCatalogListener>();

export function publishWorkspaceCatalogChange(change: WorkspaceCatalogChange): void {
	for (const listener of listeners) {
		listener(change);
	}
}

export function subscribeWorkspaceCatalogChange(listener: WorkspaceCatalogListener): () => void {
	listeners.add(listener);

	return () => {
		listeners.delete(listener);
	};
}
