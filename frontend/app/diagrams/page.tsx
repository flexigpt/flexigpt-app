import type { Ref } from 'react';
import { useCallback } from 'react';

import type { DocumentWorkspaceHandle } from '@/appsdk/app/components/tabs/document_tabs_page';
import { DocumentTabsPage } from '@/appsdk/app/components/tabs/document_tabs_page';

import type { DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import type { DiagramTab } from '@/diagrams/tabs/diagram_tabs';
import { clearDiagramRenderCache } from '@/diagrams/adapters/registry';
import { DiagramWorkspace } from '@/diagrams/components/diagram_workspace';
import { diagramSourceDirty } from '@/diagrams/session/diagram_session';
import { DIAGRAM_SESSION_OWNER } from '@/diagrams/spec';
import { DiagramSearch } from '@/diagrams/tabs/diagram_search';
import {
	createExistingDiagramTab,
	diagramTabsPersistence,
	diagramTabsPolicy,
	projectDiagramTab,
} from '@/diagrams/tabs/diagram_tabs';

interface DiagramHostProps {
	tab: DiagramTab;
	active: boolean;
	workspaceRef: Ref<DocumentWorkspaceHandle>;
	update: (project: (previous: DiagramTab) => DiagramTab) => void;
}

function DiagramHost({ tab, active, workspaceRef, update }: DiagramHostProps) {
	const changed = useCallback(
		(state: DiagramSessionSnapshot, attachmentDraft: boolean) => {
			update(previous =>
				previous.sessionID === state.sessionID ? projectDiagramTab(previous, state, attachmentDraft) : previous
			);
		},
		[update]
	);

	return <DiagramWorkspace ref={workspaceRef} document={tab.document} active={active} onStateChange={changed} />;
}

function renderWorkspace(
	tab: DiagramTab,
	active: boolean,
	ref: Ref<DocumentWorkspaceHandle>,
	update: (project: (previous: DiagramTab) => DiagramTab) => void
) {
	return <DiagramHost tab={tab} active={active} workspaceRef={ref} update={update} />;
}

function requiresConfirmation(tab: DiagramTab): boolean {
	const state = tab.document.getSnapshot();

	return Boolean(diagramSourceDirty(state) || state.prompt.trim() || state.busy || state.recovery);
}

function canRename(tab: DiagramTab): boolean {
	return ['ready', 'draft'].includes(tab.document.getSnapshot().phase);
}

// oxlint-disable-next-line no-restricted-exports
export default function DiagramsPage() {
	return (
		<DocumentTabsPage
			owner={DIAGRAM_SESSION_OWNER}
			policy={diagramTabsPolicy}
			persistence={diagramTabsPersistence}
			createExisting={createExistingDiagramTab}
			searchComponent={DiagramSearch}
			renderWorkspace={renderWorkspace}
			canRename={canRename}
			requiresConfirmation={requiresConfirmation}
			onDispose={clearDiagramRenderCache}
			labels={{
				singular: 'diagram',
				newDocument: 'New diagram',
				tabs: 'Diagram tabs',
				busy: 'Diagram work in progress',
				discard:
					'Unsaved source and unsubmitted composer changes will be discarded. Saved Session history will remain available.',
			}}
		/>
	);
}
