import type { SubmitEventHandler } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertCircle, FiRefreshCcw, FiTool } from 'react-icons/fi';

import type { JSONObject } from '@/appsdk/jsonschema/spec/json';
import type { ToolJSONSchema } from '@/appsdk/tools/spec/tool';
import { MessageContentCard } from '@/appsdk/app/components/markdown/markdown_content_card';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { useModalDialogController } from '@/appsdk/app/components/modal/use_dialog_controller';
import {
	buildExampleFromDraft7Schema,
	getJSONObject,
	getPropertiesFromJSONSchema,
	getRequiredFromJSONSchema,
} from '@/appsdk/app/lib/jsonschema_utils';

import { focusTextInputAtEnd } from '@/chats/lib/focus_input';

interface ToolUserArgsModalProps {
	isOpen: boolean;
	onClose: () => void;

	toolLabel: string;
	schema: ToolJSONSchema | undefined;
	existingInstance?: string;
	modalIdentity?: string;
	isLoading?: boolean;
	loadError?: string;
	onSave: (newInstance: string) => void;
}

interface FormState {
	rawJson: string;
}

function toPrettyJSON(value: unknown): string {
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
}

function asJsonMarkdownBlock(json: string): string {
	return `\`\`\`json\n${json}\n\`\`\``;
}

function getInitialRawJson(existingInstance?: string): string {
	if (existingInstance && existingInstance.trim() !== '') {
		try {
			const parsed = JSON.parse(existingInstance);
			return JSON.stringify(parsed, null, 2);
		} catch {
			return existingInstance;
		}
	}

	return '{}';
}

function ToolUserArgsModalContent({
	toolLabel,
	schema,
	existingInstance,
	isLoading = false,
	loadError,
	onSave,
}: Omit<ToolUserArgsModalProps, 'isOpen' | 'onClose'>) {
	const { requestClose } = useModalDialogController();
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);

	const [formData, setFormData] = useState<FormState>(() => ({
		rawJson: getInitialRawJson(existingInstance),
	}));
	const [error, setError] = useState<string | null>(null);

	const objectSchema = typeof schema === 'boolean' ? undefined : schema;
	const schemaObj = useMemo(() => getJSONObject(objectSchema), [objectSchema]);
	const properties = useMemo(() => getPropertiesFromJSONSchema(objectSchema) ?? ({} as JSONObject), [objectSchema]);
	const requiredKeys = useMemo(() => getRequiredFromJSONSchema(objectSchema) ?? [], [objectSchema]);

	const allKeys = useMemo(() => Object.keys(properties), [properties]);
	const optionalKeys = useMemo(() => allKeys.filter(k => !requiredKeys.includes(k)), [allKeys, requiredKeys]);

	const exampleInstanceObj = useMemo(() => (schemaObj ? buildExampleFromDraft7Schema(schemaObj) : {}), [schemaObj]);

	const schemaPretty = useMemo(
		() => (typeof schema === 'boolean' ? String(schema) : schemaObj ? toPrettyJSON(schemaObj) : null),
		[schema, schemaObj]
	);
	const examplePretty = useMemo(() => toPrettyJSON(exampleInstanceObj), [exampleInstanceObj]);

	const schemaMarkdown = useMemo(() => (schemaPretty ? asJsonMarkdownBlock(schemaPretty) : null), [schemaPretty]);
	const exampleMarkdown = useMemo(() => asJsonMarkdownBlock(examplePretty), [examplePretty]);

	useEffect(() => {
		let raf1 = 0;
		let raf2 = 0;
		raf1 = window.requestAnimationFrame(() => {
			raf2 = window.requestAnimationFrame(() => {
				focusTextInputAtEnd(textareaRef.current);
			});
		});
		return () => {
			window.cancelAnimationFrame(raf1);
			window.cancelAnimationFrame(raf2);
		};
	}, []);

	const handleFormat = () => {
		const raw = formData.rawJson.trim();
		if (!raw) {
			setFormData({ rawJson: '{}' });
			setError(null);
			return;
		}

		try {
			const parsed = JSON.parse(raw);
			setFormData({ rawJson: JSON.stringify(parsed, null, 2) });
			setError(null);
		} catch (err) {
			setError((err as Error).message || 'Invalid JSON. Please fix it and try again.');
		}
	};

	const handleUseExample = () => {
		setFormData({ rawJson: examplePretty });
		setError(null);
	};

	const handleSubmit: SubmitEventHandler<HTMLFormElement> = e => {
		e.preventDefault();
		e.stopPropagation();

		if (isLoading || loadError) {
			setError(loadError || 'Wait for the tool definition to load.');
			return;
		}

		const raw = formData.rawJson.trim();
		if (!raw) {
			onSave('');
			requestClose();
			return;
		}

		try {
			JSON.parse(raw);
		} catch {
			setError('Tool options must be valid JSON.');
			return;
		}

		onSave(raw);
		requestClose();
	};

	return (
		<ModalPanelLayout width="form">
			<ModalHeader
				title={
					<span className="flex items-center gap-2">
						<FiTool size={16} />
						<span>Tool options</span>
						<span className="badge badge-neutral">{toolLabel}</span>
					</span>
				}
				onClose={requestClose}
			/>

			{/* stacked content */}
			<form
				noValidate
				onSubmit={handleSubmit}
				className="flex min-h-0 flex-1 flex-col"
				onKeyDownCapture={e => {
					e.stopPropagation();
				}}
				onKeyUpCapture={e => {
					e.stopPropagation();
				}}
			>
				<ModalBodyLayout>
					{/* small summary (optional but useful) */}
					<div className="space-y-1 text-xs">
						{schemaObj ? (
							<>
								{requiredKeys.length > 0 ? (
									<div>
										<span className="font-semibold">Required keys:</span> {requiredKeys.join(', ')}
									</div>
								) : (
									<div>There are no required keys for this tool.</div>
								)}
								{optionalKeys.length > 0 && (
									<div>
										<span className="font-semibold">Optional keys:</span> {optionalKeys.join(', ')}
									</div>
								)}
							</>
						) : (
							<div>
								{schema === false
									? 'This tool does not accept any user configuration.'
									: 'There are no required configuration keys for this tool.'}
							</div>
						)}
					</div>

					{/* Editor */}
					<div className="space-y-2">
						<div className="flex items-center justify-between">
							<label htmlFor="tool-user-args-json" className="label p-1">
								<span className="text-sm">Options (JSON)</span>
							</label>

							<div className="flex items-center gap-2">
								<button
									type="button"
									className="btn btn-xs bg-base-300 rounded-lg"
									onClick={handleFormat}
									title="Format JSON"
								>
									<FiRefreshCcw size={12} />
									<span className="ml-1">Format</span>
								</button>

								{schemaObj && (
									<button
										type="button"
										className="btn btn-xs bg-base-300 rounded-lg"
										onClick={handleUseExample}
										title="Replace editor contents with the full schema-derived example"
									>
										Use example
									</button>
								)}
							</div>
						</div>

						<textarea
							ref={textareaRef}
							id="tool-user-args-json"
							className={`textarea w-full rounded-xl font-mono text-xs ${error ? 'textarea-error' : ''}`}
							rows={12}
							value={formData.rawJson}
							onChange={e => {
								setFormData({ rawJson: e.target.value });
								if (error && !loadError) {
									setError(null);
								}
							}}
							spellCheck={false}
							placeholder={schemaObj ? '{\n  "key": "value"\n}' : 'JSON object; structure depends on this tool.'}
						/>

						<div className="min-h-6 text-xs">
							{isLoading ? <span>Loading tool definition...</span> : null}
							{(loadError || error) && (
								<span className="text-error flex items-center gap-1">
									<FiAlertCircle size={12} /> {loadError || error}
								</span>
							)}
						</div>
					</div>

					{/* Example block (full) */}
					<div className="bg-base-300 rounded-xl p-3">
						<div className="mb-2 text-sm font-semibold">Example options (all keys)</div>
						<MessageContentCard
							messageID={`tool-args:example:${toolLabel}`}
							content={exampleMarkdown}
							isBusy={false}
							align="items-start text-left"
							renderAsMarkdown={true}
						/>
						<div className="mt-2 text-xs opacity-80">
							Full example includes all schema properties. Defaults/enums are respected when present.
						</div>
					</div>

					{/* JSON Schema block */}
					<div className="bg-base-300 rounded-xl p-3">
						<div className="mb-2 text-sm font-semibold">JSON Schema</div>
						{schemaMarkdown ? (
							<MessageContentCard
								messageID={`tool-args:schema:${toolLabel}`}
								content={schemaMarkdown}
								isBusy={false}
								align="items-start text-left"
								renderAsMarkdown={true}
							/>
						) : (
							<div className="text-xs opacity-80">No schema provided for this tool.</div>
						)}
					</div>
				</ModalBodyLayout>

				{/* footer */}
				<ModalActions>
					<button
						type="button"
						className="btn bg-base-300 rounded-xl"
						onClick={() => {
							requestClose();
						}}
					>
						Cancel
					</button>
					<button type="submit" className="btn btn-primary rounded-xl" disabled={isLoading || Boolean(loadError)}>
						Save
					</button>
				</ModalActions>
			</form>
		</ModalPanelLayout>
	);
}

export function ToolUserArgsModal(props: ToolUserArgsModalProps) {
	if (!props.isOpen) {
		return null;
	}

	const remountKey = JSON.stringify({
		modalIdentity: props.modalIdentity ?? props.toolLabel,
		existingInstance: props.existingInstance ?? null,
	});

	return (
		<ModalDialogLayout isOpen={props.isOpen} onClose={props.onClose} blockCancel>
			<ToolUserArgsModalContent key={remountKey} {...props} />
		</ModalDialogLayout>
	);
}
