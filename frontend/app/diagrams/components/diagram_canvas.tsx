import { useEffect, useMemo, useRef, useState } from 'react';
import { LuCrosshair, LuPencil, LuSquarePen, LuTriangleAlert, LuX } from 'react-icons/lu';

import { useIsDarkTheme } from '@/appsdk/app/hooks/use_host_theme';
import type { SvgTheme } from '@/appsdk/app/components/svg/svg_asset';
import { InteractiveSvgViewport } from '@/appsdk/app/components/svg/interactive_svg_viewport';

import type { DiagramSession, DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import type { DiagramPreview, DiagramRenderFailure, DiagramSource, SelectionContext } from '@/diagrams/spec';
import { diagramAdapter, renderDiagram } from '@/diagrams/adapters/registry';
import { diagramSurfaceClassName, diagramWarningSurfaceClassName } from '@/diagrams/components/diagram_surface_styles';
import { diagramFileStem } from '@/diagrams/lib/formats';
import { diagramRenderFailure } from '@/diagrams/lib/selection';
import { diagramSessionLocked, displayedDiagram } from '@/diagrams/session/diagram_session';
import { sameDiagram } from '@/diagrams/spec';

interface DiagramCanvasProps {
	document: DiagramSession;
	state: DiagramSessionSnapshot;
	onAskAI: () => void;
	onEditCode: (range?: [number, number], error?: boolean, charRange?: [number, number]) => void;
	onRepair: (source: DiagramSource, error: DiagramRenderFailure) => void;
	onEditInvalid: (source: DiagramSource, error: DiagramRenderFailure) => void;
}

interface FailedPreview {
	document: DiagramSource;
	theme: SvgTheme;
	error: DiagramRenderFailure;
}

export function DiagramCanvas({ document, state, onAskAI, onEditCode, onRepair, onEditInvalid }: DiagramCanvasProps) {
	const dark = useIsDarkTheme();
	const [forcedTheme, setForcedTheme] = useState<SvgTheme>();

	const theme = forcedTheme ?? (dark ? 'dark' : 'light');

	const shown = displayedDiagram(state);
	const generation = useRef(0);

	const [preview, setPreview] = useState<DiagramPreview>();
	const [failure, setFailure] = useState<FailedPreview>();

	const format = shown.format;
	const source = shown.source;

	const request = useMemo(() => ({ format, source }), [format, source]);

	useEffect(() => {
		const current = ++generation.current;

		if (!request.source.trim()) {
			return;
		}

		let active = true;

		const timer = window.setTimeout(() => {
			void renderDiagram(request, theme)
				.then(asset => {
					if (!active || generation.current !== current) {
						return;
					}

					setPreview({
						...request,
						asset,
					});

					setFailure(undefined);
				})
				.catch((cause: unknown) => {
					if (!active || generation.current !== current) {
						return;
					}

					setFailure({
						document: request,
						theme,
						error: diagramRenderFailure(cause),
					});
				});
		}, 200);

		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [request, theme]);

	const currentFailure =
		failure && sameDiagram(request, failure.document) && failure.theme === theme ? failure.error : undefined;

	const invalid = state.historicalID ? undefined : state.history.invalid;

	const generatedFailure = invalid && !sameDiagram(state.working, invalid) ? invalid : undefined;

	const error = currentFailure ?? generatedFailure?.error;

	const errorSource: DiagramSource = currentFailure || !generatedFailure ? request : generatedFailure;

	const currentPreview = preview && source.trim() ? preview : undefined;

	const rendering =
		Boolean(source.trim()) &&
		!currentFailure &&
		(!sameDiagram(currentPreview, request) || currentPreview?.asset.theme !== theme);

	const locked = diagramSessionLocked(state);
	const historical = Boolean(state.historicalID);

	const resolveSelection = (element: SVGElement): SelectionContext | null => {
		if (!currentPreview || rendering || historical || error) {
			return null;
		}

		return diagramAdapter(currentPreview.format).resolveClick(element, currentPreview.source);
	};

	const resolveAnchor = (element: SVGElement, selection: SelectionContext): Element | null => {
		if (!currentPreview || rendering || historical || error) {
			return null;
		}

		return diagramAdapter(currentPreview.format).resolveAnchor?.(element, selection) ?? null;
	};

	return (
		<div className="relative size-full min-h-0 min-w-0 overflow-hidden rounded-2xl">
			{currentPreview ? (
				<InteractiveSvgViewport<SelectionContext>
					asset={currentPreview.asset}
					theme={theme}
					onThemeChange={next => {
						document.selectTarget(null);
						setForcedTheme(next);
					}}
					filePrefix={diagramFileStem(state.title)}
					label="Diagram canvas"
					selection={state.selection}
					disabled={locked || historical || rendering}
					dimmed={Boolean(error)}
					resolveSelection={resolveSelection}
					resolveAnchor={resolveAnchor}
					onSelectionChange={selection => {
						document.selectTarget(selection);
					}}
					renderSelection={(selection, { closeExpanded }) => (
						<div className={`${diagramSurfaceClassName} flex max-w-full items-center gap-1 p-1 text-xs shadow-sm`}>
							<LuCrosshair size={14} className="ml-1 shrink-0" />

							<span className="max-w-36 truncate px-1" title={selection.label}>
								{selection.label}
							</span>

							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								onClick={() => {
									closeExpanded();
									onAskAI();
								}}
							>
								Ask AI
							</button>

							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								onClick={() => {
									closeExpanded();
									onEditCode(selection.lineRange, false, selection.charRange);
								}}
							>
								Edit code
							</button>

							<button
								type="button"
								className="btn btn-ghost btn-xs btn-circle"
								aria-label="Clear selected target"
								onClick={() => {
									document.selectTarget(null);
								}}
							>
								<LuX size={14} />
							</button>
						</div>
					)}
				/>
			) : (
				<div className="bg-base-100 flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
					{rendering ? (
						<output className="text-base-content/60 flex items-center gap-2 text-sm">
							<span className="loading loading-dots loading-sm" />
							Rendering diagram
						</output>
					) : !error ? (
						<>
							<p className="text-base-content/60 text-sm">Describe a diagram or start with source code.</p>

							<div className="flex flex-wrap justify-center gap-2">
								<button type="button" className="btn btn-sm bg-base-200 rounded-xl" onClick={onAskAI} disabled={locked}>
									<LuSquarePen size={15} />
									Ask AI
								</button>

								<button
									type="button"
									className="btn btn-sm bg-base-200 rounded-xl"
									onClick={() => {
										onEditCode();
									}}
								>
									<LuPencil size={15} />
									Edit code
								</button>
							</div>
						</>
					) : null}
				</div>
			)}

			{rendering && currentPreview ? (
				<output className={`${diagramSurfaceClassName} absolute bottom-3 left-3 px-3 py-1 text-xs shadow-sm`}>
					Rendering...
				</output>
			) : null}

			{error ? (
				<div
					role="alert"
					className={`${diagramWarningSurfaceClassName} absolute inset-x-4 top-16 z-10 mx-auto max-w-2xl p-3 text-xs shadow-sm`}
				>
					<div className="text-warning flex items-start gap-2 font-medium">
						<LuTriangleAlert className="mt-px shrink-0" size={14} aria-hidden="true" />
						<span>
							{generatedFailure
								? 'The generated diagram could not be rendered.'
								: 'The working source could not be rendered.'}
						</span>
					</div>

					<pre className="app-scrollbar-thin text-error mt-2 max-h-32 overflow-auto font-mono wrap-break-word whitespace-pre-wrap">
						{error.message}
					</pre>

					<div className="mt-3 flex flex-wrap gap-2">
						<button
							type="button"
							className="btn btn-xs rounded-lg"
							disabled={locked || historical}
							onClick={() => {
								if (generatedFailure && !currentFailure) {
									onEditInvalid(errorSource, error);
								} else {
									onEditCode(error.line ? [error.line, error.line] : undefined, true);
								}
							}}
						>
							Edit manually
						</button>

						<button
							type="button"
							className="btn btn-neutral btn-xs rounded-lg"
							disabled={locked || historical}
							onClick={() => {
								onRepair(errorSource, error);
							}}
						>
							Fix with AI
						</button>
					</div>
				</div>
			) : null}
		</div>
	);
}
