import type { RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import { LuRotateCcw, LuSave, LuUpload } from 'react-icons/lu';

import type { SourceCodeEditorHandle } from '@/appsdk/app/components/codeeditor/source_code_editor';
import { SourceCodeEditor } from '@/appsdk/app/components/codeeditor/source_code_editor';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { CopyButton } from '@/appsdk/app/components/patterns/copy_button';
import { DownloadButton } from '@/appsdk/app/components/patterns/download_button';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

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
	importing?: boolean;
}

interface DiagramCodeActionsProps {
	document: DiagramSession;
	state: DiagramSessionSnapshot;
	onImportingChange?: (importing: boolean) => void;
}

const CODE_ACTION_BUTTON_CLASSES = 'btn btn-ghost btn-sm btn-circle size-9 min-h-9 min-w-9 shrink-0 p-0';

export function DiagramCodeActions({ document, state, onImportingChange }: DiagramCodeActionsProps) {
	const fileInput = useRef<HTMLInputElement>(null);
	const [pendingImport, setPendingImport] = useState<DiagramSource>();
	const [importing, setImporting] = useState(false);

	const shown = displayedDiagram(state);
	const definition = FORMAT_DEFINITIONS[shown.format];
	const locked = diagramSessionLocked(state);
	const historical = Boolean(state.historicalID);
	const dirty = diagramSourceDirty(state);
	const saveDisabled = locked || importing || (!dirty && state.persisted) || (!shown.source && !state.persisted);

	const setImportState = (next: boolean) => {
		setImporting(next);
		onImportingChange?.(next);
	};

	useEffect(() => {
		return () => {
			onImportingChange?.(false);
		};
	}, [onImportingChange]);

	const handleImport = async (file: File) => {
		const captured = document.getSnapshot();

		if (importing || diagramSessionLocked(captured) || captured.historicalID) {
			return;
		}

		setImportState(true);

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
			setImportState(false);
		}
	};

	return (
		<>
			<div className="flex flex-col items-center gap-1">
				<HoverTip content="Copy diagram source" placement="right">
					<span className="inline-flex">
						<CopyButton
							size={15}
							value={shown.source}
							className={CODE_ACTION_BUTTON_CLASSES}
							aria-label="Copy diagram source"
							disabled={!shown.source}
						/>
					</span>
				</HoverTip>

				{!historical ? (
					<HoverTip content="Import diagram source" placement="right">
						<span className="inline-flex">
							<button
								type="button"
								className={CODE_ACTION_BUTTON_CLASSES}
								disabled={locked || importing}
								aria-label="Import diagram source"
								onClick={() => {
									fileInput.current?.click();
								}}
							>
								<LuUpload size={15} />
							</button>
						</span>
					</HoverTip>
				) : null}

				<HoverTip content="Export diagram source" placement="right">
					<span className="inline-flex">
						<DownloadButton
							size={15}
							className={CODE_ACTION_BUTTON_CLASSES}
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
					</span>
				</HoverTip>

				{historical ? (
					<HoverTip content="Show working copy" placement="right">
						<span className="inline-flex">
							<button
								type="button"
								className={CODE_ACTION_BUTTON_CLASSES}
								aria-label="Show working copy"
								onClick={() => {
									document.viewVersion();
								}}
							>
								<LuRotateCcw size={15} />
							</button>
						</span>
					</HoverTip>
				) : (
					<HoverTip content="Save diagram source" placement="right">
						<span className="inline-flex">
							<button
								type="button"
								className={CODE_ACTION_BUTTON_CLASSES}
								disabled={saveDisabled}
								aria-label="Save diagram source"
								onClick={() => {
									void document.save();
								}}
							>
								<LuSave size={15} />
							</button>
						</span>
					</HoverTip>
				)}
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
						setPendingImport(undefined);
					}
				}}
			/>
		</>
	);
}

export function DiagramCodePanel({ document, state, editorRef, importing = false }: DiagramCodePanelProps) {
	const shown = displayedDiagram(state);
	const definition = FORMAT_DEFINITIONS[shown.format];
	const locked = diagramSessionLocked(state);
	const historical = Boolean(state.historicalID);

	const save = () => {
		if (!locked && !historical && !importing) {
			void document.save();
		}
	};

	return (
		<section className="flex size-full min-h-0 min-w-0 flex-col">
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
		</section>
	);
}
