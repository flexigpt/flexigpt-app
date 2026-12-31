import { useState } from 'react';
import { LuCheck, LuHistory, LuRotateCcw, LuTriangleAlert } from 'react-icons/lu';

import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { EmptyState } from '@/appsdk/app/components/patterns/empty_state';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { DiagramSession, DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import type { DiagramVersion } from '@/diagrams/spec';
import { diagramSurfaceClassName, diagramWarningSurfaceClassName } from '@/diagrams/components/diagram_surface_styles';
import { FORMAT_DEFINITIONS } from '@/diagrams/lib/formats';
import { diagramSessionLocked, diagramSourceDirty } from '@/diagrams/session/diagram_session';

interface DiagramTimelineProps {
	document: DiagramSession;
	state: DiagramSessionSnapshot;
	onSelected?: () => void;
}

function timelineCardClassName(selected: boolean): string {
	return selected
		? 'border-primary/30 bg-primary/10 rounded-xl border p-2 transition-colors'
		: `${diagramSurfaceClassName} p-2 transition-colors hover:bg-base-200`;
}

export function DiagramTimeline({ document, state, onSelected }: DiagramTimelineProps) {
	const [restore, setRestore] = useState<DiagramVersion>();

	const versions = state.history.versions;
	const locked = diagramSessionLocked(state);

	const select = (id?: string) => {
		document.viewVersion(id);
		onSelected?.();
	};

	return (
		<section className="flex size-full min-h-0 min-w-0 flex-col">
			<div className="flex min-h-9 shrink-0 items-center justify-between gap-2 px-2">
				<div className="flex items-center gap-2 text-xs font-medium">
					<LuHistory size={15} />
					Versions
				</div>

				<span className="text-base-content/60 text-xs">{versions.length}</span>
			</div>

			<div className="app-scrollbar-thin min-h-0 flex-1 space-y-2 overflow-y-auto p-1">
				<button
					type="button"
					onClick={() => {
						select();
					}}
					aria-pressed={!state.historicalID}
					className={`flex w-full items-center justify-between gap-2 text-left text-xs ${timelineCardClassName(!state.historicalID)}`}
				>
					<span>Working copy</span>
					{diagramSourceDirty(state) ? (
						<StatusBadge tone="warning">Modified</StatusBadge>
					) : (
						<StatusBadge>{FORMAT_DEFINITIONS[state.working.format].label}</StatusBadge>
					)}
				</button>

				{versions.length === 0 && !state.validating ? (
					<EmptyState className="px-2 py-4 text-xs">Completed AI diagram versions will appear here.</EmptyState>
				) : null}

				{versions.map((version, index) => {
					const selected = state.historicalID === version.id;
					const latest = index === versions.length - 1;

					return (
						<article key={version.id} className={timelineCardClassName(selected)}>
							<button
								type="button"
								className="flex w-full items-center gap-2 text-left text-xs"
								aria-pressed={selected}
								onClick={() => {
									select(version.id);
								}}
							>
								<span
									aria-hidden="true"
									className={`size-2 shrink-0 rounded-full ${
										selected || (latest && !state.historicalID) ? 'bg-primary' : 'bg-base-content/25'
									}`}
								/>

								<span className="font-medium">v{index + 1}</span>

								<StatusBadge>{FORMAT_DEFINITIONS[version.format].label}</StatusBadge>

								{selected ? <LuCheck size={14} className="ml-auto" /> : null}
							</button>

							<time dateTime={version.createdAt} className="text-base-content/50 mt-1 block pl-4 text-[11px]">
								{new Date(version.createdAt).toLocaleString()}
							</time>

							<details className="mt-2 pl-4 text-xs">
								<summary className="text-base-content/70 cursor-pointer">AI notes</summary>

								<p className="mt-2 wrap-break-word whitespace-pre-wrap">{version.summary}</p>
							</details>

							{selected ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs mt-2 rounded-lg"
									disabled={locked}
									onClick={() => {
										setRestore(version);
									}}
								>
									<LuRotateCcw size={13} />
									Use as working copy
								</button>
							) : null}
						</article>
					);
				})}

				{state.validating ? (
					<output className="text-base-content/60 flex items-center gap-2 p-2 text-xs">
						<span className="loading loading-dots loading-xs" />
						Validating diagram
					</output>
				) : null}

				{state.history.invalid ? (
					<div className={`${diagramWarningSurfaceClassName} flex items-start gap-2 p-2 text-xs`}>
						<LuTriangleAlert className="text-warning mt-0.5 shrink-0" size={14} aria-hidden="true" />
						<span className="min-w-0 wrap-break-word">The last generated source requires correction.</span>
					</div>
				) : null}
			</div>

			<ModalConfirmDialog
				isOpen={restore !== undefined}
				title="Restore this version?"
				message="The selected version will replace the working source. All AI versions will remain available."
				confirmLabel="Use as working copy"
				confirmTone="warning"
				confirmDisabled={locked}
				onClose={() => {
					setRestore(undefined);
				}}
				onConfirm={() => {
					if (restore) {
						document.restoreVersion(restore);
						onSelected?.();
					}
				}}
			/>
		</section>
	);
}
