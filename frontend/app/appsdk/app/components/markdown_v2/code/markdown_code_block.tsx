import { memo, useCallback, useId, useMemo, useState } from 'react';
import { FiAlertTriangle, FiChevronDown, FiChevronUp } from 'react-icons/fi';

import type { CodeProps, MarkdownPreviewStatus } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { CopyButton } from '@/appsdk/app/components/copy_button';
import { DownloadButton } from '@/appsdk/app/components/download_button';
import { useNearViewport } from '@/appsdk/app/components/markdown_v2/code/use_near_viewport';
import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';

interface PreviewError {
	key: object;
	message?: string;
}

interface ExpansionOverride {
	key: object;
	expanded: boolean;
}

const actionClassName =
	'btn btn-xs app-text-code flex items-center border-none bg-transparent font-mono shadow-none hover:opacity-60';

const PlainCode = memo(function PlainCode({ value }: { value: string }) {
	return (
		<pre className="app-text-code overflow-auto rounded-sm bg-transparent p-2 text-sm">
			<code>{value}</code>
		</pre>
	);
});

/**
 * Code presentation is independent of diagram and diff implementations.
 *
 * A preview augments the source block. A registered fence renderer
 * replaces it before this component is reached.
 */
export const CodeBlock = memo(function CodeBlock(props: CodeProps) {
	const {
		language,
		value,
		isBusy,
		diffPathCache,
		diffPathCacheReady = true,
		defaultExpanded,
		disableControls = false,
		messageDiffID,
	} = props;

	const config = useRendererConfig();

	const bodyID = useId();

	const preview = config.previewFor(language);
	const Preview = preview?.Component;

	const Highlighter = config.highlighter;

	const diff = config.diff;
	const DiffControl = diff?.Control;

	// Expansion belongs to the source and renderer, not the configuration object.
	const sourceKey = useMemo(
		() => ({
			language,
			value,
			Preview,
		}),
		// oxlint-disable-next-line react/preserve-manual-memoization
		[language, Preview, value]
	);

	const [previewError, setPreviewError] = useState<PreviewError | null>(null);

	const [expansion, setExpansion] = useState<ExpansionOverride | null>(null);

	const currentError = preview && !isBusy && previewError?.key === sourceKey ? previewError : null;

	const ordinaryDefault = defaultExpanded ?? config.defaults.defaultCodeBlockExpanded;

	const initialExpanded = preview
		? currentError
			? (preview.expandOnError?.(props) ?? true)
			: (preview.defaultExpanded ?? false)
		: ordinaryDefault;

	const isExpanded = expansion?.key === sourceKey ? expansion.expanded : initialExpanded;

	const controlsEnabled = !disableControls;
	const richControlsEnabled = controlsEnabled && !isBusy;

	const { elementRef, activated } = useNearViewport(
		!isBusy && Boolean(Highlighter || Preview),
		config.code.viewportMargin
	);

	const shouldHighlight = !isBusy && activated && isExpanded && Boolean(value.trim());

	const isDiffLike = useMemo(() => {
		if (!richControlsEnabled || !diff) {
			return false;
		}

		/*
		 * A custom fence may delegate source presentation to CodeBlock.
		 * It still owns its language and is not automatically a patch.
		 */
		if (config.fences[language]) {
			return false;
		}

		return diff.matches(value, language);
	}, [config, diff, language, richControlsEnabled, value]);

	const toggleExpanded = useCallback(() => {
		setExpansion({
			key: sourceKey,
			expanded: !isExpanded,
		});
	}, [isExpanded, sourceKey, setExpansion]);

	const fetchValue = useCallback(async () => value, [value]);

	const handlePreviewStatusChange = useCallback(
		(status: MarkdownPreviewStatus, message?: string) => {
			if (status === 'error') {
				setPreviewError({
					key: sourceKey,
					message,
				});

				return;
			}

			if (status === 'rendered') {
				setPreviewError(previous => (previous?.key === sourceKey ? null : previous));
			}
		},
		[sourceKey, setPreviewError]
	);

	const headerLabel =
		currentError && preview ? preview.errorLabel : preview ? (preview.label ?? `${language} Code`) : language || 'text';

	const headerTitle = currentError ? (currentError.message ?? preview?.errorLabel) : undefined;

	const fallback = <PlainCode value={value} />;

	return (
		<>
			<div ref={elementRef} className="app-bg-code my-4 overflow-hidden rounded-lg">
				<div className="app-bg-code-header flex min-h-8 min-w-0 items-center justify-between gap-2 px-2 py-0.5 font-mono">
					<div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden font-mono text-xs" title={headerTitle}>
						<span
							className={`inline-flex max-w-48 min-w-0 shrink-0 items-center gap-1 leading-none ${
								currentError ? 'text-error' : 'app-text-code capitalize'
							}`}
						>
							{currentError ? <FiAlertTriangle aria-hidden="true" size={14} className="block shrink-0" /> : null}

							<span className="truncate font-mono leading-none">{headerLabel}</span>
						</span>

						{isDiffLike && DiffControl ? (
							<DiffControl
								language={language}
								diffText={value}
								isBusy={!richControlsEnabled}
								pathCache={diffPathCache}
								pathCacheReady={diffPathCacheReady}
								messageDiffID={messageDiffID}
							/>
						) : null}
					</div>

					{controlsEnabled ? (
						<div className="flex shrink-0 items-center gap-1">
							{richControlsEnabled
								? config.codeActions.map(({ id, Component }) => (
										<Component key={id} {...props} isExpanded={isExpanded} toggleExpanded={toggleExpanded} />
									))
								: null}

							{config.code.download ? (
								<DownloadButton language={language} valueFetcher={fetchValue} size={16} className={actionClassName} />
							) : null}

							{config.code.copy ? <CopyButton value={value} size={16} className={actionClassName} /> : null}

							<button
								type="button"
								className={actionClassName}
								onClick={toggleExpanded}
								aria-expanded={isExpanded}
								aria-controls={isExpanded ? bodyID : undefined}
								title={isExpanded ? 'Collapse code' : 'Expand code'}
							>
								{isExpanded ? (
									<FiChevronUp aria-hidden="true" size={16} />
								) : (
									<FiChevronDown aria-hidden="true" size={16} />
								)}

								<span className="sr-only">{isExpanded ? 'Collapse code' : 'Expand code'}</span>
							</button>
						</div>
					) : null}
				</div>

				{isExpanded ? (
					<div
						id={bodyID}
						className="app-text-code p-1"
						style={{
							fontSize: 14,
							lineHeight: 1.5,
						}}
					>
						{shouldHighlight && Highlighter ? (
							<Highlighter language={language} value={value} fallback={fallback} />
						) : (
							fallback
						)}
					</div>
				) : null}
			</div>

			{Preview && richControlsEnabled && activated ? (
				<Preview code={value} language={language} onRenderStatusChange={handlePreviewStatusChange} />
			) : null}
		</>
	);
});
