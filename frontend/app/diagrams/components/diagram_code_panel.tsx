import type { RefObject } from 'react';
import { useRef, useState } from 'react';
import { LuSave, LuUpload } from 'react-icons/lu';

import type { SourceCodeEditorHandle } from '@/appsdk/app/components/codeeditor/source_code_editor';
import { SourceCodeEditor } from '@/appsdk/app/components/codeeditor/source_code_editor';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { CopyButton } from '@/appsdk/app/components/patterns/copy_button';
import { DownloadButton } from '@/appsdk/app/components/patterns/download_button';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { DiagramSession, DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import type { DiagramSource } from '@/diagrams/spec';
import {
	DIAGRAM_FILE_ACCEPT,
	diagramEditorLanguage,
	diagramFileStem,
	FORMAT_DEFINITIONS,
	importDiagramFile,
} from '@/diagrams/lib/formats';
import { diagramSessionLocked, diagramSourceDirty, displayedDiagram } from '@/diagrams/session/diagram_session';

interface DiagramCodePanelProps {
	document: DiagramSession;
	state: DiagramSessionSnapshot;
	editorRef: RefObject<SourceCodeEditorHandle | null>;
}

export function DiagramCodePanel({ document, state, editorRef }: DiagramCodePanelProps) {
	const fileInput = useRef<HTMLInputElement>(null);

	const [pendingImport, setPendingImport] = useState<DiagramSource>();
	const [importing, setImporting] = useState(false);

	const shown = displayedDiagram(state);
	const definition = FORMAT_DEFINITIONS[shown.format];
	const locked = diagramSessionLocked(state);
	const historical = Boolean(state.historicalID);

	const versionIndex = state.history.versions.findIndex(version => version.id === state.historicalID);

	const dirty = diagramSourceDirty(state);

	const save = () => {
		if (!locked && !historical && !importing) {
			void document.save();
		}
	};

	const handleImport = async (file: File) => {
		const captured = document.getSnapshot();

		if (diagramSessionLocked(captured)) {
			return;
		}

		setImporting(true);

		try {
			const imported = await importDiagramFile(file);
			const current = document.getSnapshot();

			if (diagramSessionLocked(current) || current.historicalID || current.working !== captured.working) {
				throw new Error('The diagram changed during import. Select the file again.');
			}

			if (current.working.source.trim()) {
				setPendingImport(imported);
			} else {
				document.replaceWorking(imported);
			}
		} catch (cause) {
			document.reportError(cause);
		} finally {
			setImporting(false);
		}
	};

	return (
		<section className="flex size-full min-h-0 min-w-0 flex-col gap-1">
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-1 p-1">
				<div className="flex min-w-0 items-center gap-1.5 text-xs">
					<span className="font-medium">{historical ? `Code (v${versionIndex + 1})` : 'Code'}</span>

					<StatusBadge>{definition.label}</StatusBadge>

					{!historical && dirty ? <span className="text-warning text-xs">Modified</span> : null}
				</div>

				<div className="flex shrink-0 items-center gap-0.5">
					<CopyButton
						size={14}
						value={shown.source}
						className="btn btn-ghost btn-xs rounded-lg"
						aria-label="Copy diagram source"
						disabled={!shown.source}
					/>

					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						disabled={locked || historical || importing}
						onClick={() => fileInput.current?.click()}
					>
						<LuUpload size={14} />
						Import
					</button>

					<DownloadButton
						size={14}
						label="Export"
						className="btn btn-ghost btn-xs rounded-lg"
						disabled={!shown.source}
						aria-label="Export diagram source"
						valueFetcher={async () => ({
							content: shown.source,
							fileName: `${diagramFileStem(state.title)}.${definition.extension}`,
							extension: definition.extension,
							filterDisplayName: `${definition.label} source`,
						})}
						onDownloadError={cause => {
							document.reportError(cause);
						}}
					/>

					<button
						type="button"
						className="btn btn-neutral btn-xs rounded-lg"
						disabled={
							locked || historical || importing || (!dirty && state.persisted) || (!shown.source && !state.persisted)
						}
						onClick={save}
					>
						<LuSave size={14} />
						Save
					</button>
				</div>

				<input
					ref={fileInput}
					type="file"
					className="hidden"
					accept={DIAGRAM_FILE_ACCEPT}
					onChange={event => {
						const file = event.currentTarget.files?.[0];

						event.currentTarget.value = '';

						if (file) {
							void handleImport(file);
						}
					}}
				/>
			</div>

			{historical ? (
				<div className="bg-base-100 flex items-center justify-between gap-2 rounded-xl px-2 py-1 text-xs">
					<span>Historical source</span>

					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						onClick={() => {
							document.viewVersion();
						}}
					>
						Working copy
					</button>
				</div>
			) : null}

			<div className="min-h-0 min-w-0 flex-1 overflow-hidden">
				<SourceCodeEditor
					ref={editorRef}
					value={shown.source}
					onChange={source => {
						document.setSource(source);
					}}
					onSave={save}
					readOnly={locked || historical || importing}
					language={diagramEditorLanguage(shown.format)}
					ariaLabel={`${definition.label} diagram source`}
				/>
			</div>

			<ModalConfirmDialog
				isOpen={pendingImport !== undefined}
				onClose={() => {
					setPendingImport(undefined);
				}}
				title="Replace working source?"
				message="The imported file replaces the current working source. Existing AI versions will be kept."
				confirmLabel="Import"
				confirmTone="warning"
				confirmDisabled={locked}
				onConfirm={() => {
					if (pendingImport) {
						document.replaceWorking(pendingImport);
					}
				}}
			/>
		</section>
	);
}
