import { useMemo, useRef, useState } from 'react';
import { FiCode, FiRotateCcw } from 'react-icons/fi';

import type { SessionOpaqueJSON } from '@/spec/session/base_core';
import type { ToolJSONSchema } from '@/spec/tool';

import { buildExampleFromDraft7Schema, isJSONObject } from '@/lib/jsonschema_utils';

import { useModalDialogController } from '@/hooks/use_dialog_controller';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

function argumentsText(value: SessionOpaqueJSON): string {
	if (value === undefined) {
		return '';
	}

	const serialized = JSON.stringify(value, null, 2);

	return serialized ?? '';
}

interface WorkflowDirectOperationSettingsModalProps {
	isOpen: boolean;
	title: string;
	schema?: ToolJSONSchema;
	value?: SessionOpaqueJSON;
	onSave: (value?: SessionOpaqueJSON) => void;
	onClose: () => void;
}

function WorkflowDirectOperationSettingsModalContent({
	title,
	schema,
	value,
	onSave,
}: Omit<WorkflowDirectOperationSettingsModalProps, 'isOpen' | 'onClose'>) {
	const { requestClose } = useModalDialogController();
	const [rawArguments, setRawArguments] = useState(() => argumentsText(value));
	const [parseError, setParseError] = useState<string>();
	const editorRef = useRef<HTMLTextAreaElement | null>(null);
	const example = useMemo(
		() => (schema === undefined || schema === false ? undefined : buildExampleFromDraft7Schema(schema)),
		[schema]
	);

	const save = () => {
		if (schema === false) {
			onSave(undefined);
			requestClose(true);
			return;
		}

		const trimmed = rawArguments.trim();
		if (!trimmed) {
			onSave(undefined);
			requestClose(true);
			return;
		}

		try {
			const parsed: SessionOpaqueJSON = JSON.parse(trimmed);
			onSave(parsed);
			requestClose(true);
		} catch {
			setParseError('Tool arguments must be valid JSON.');
			editorRef.current?.focus();
		}
	};

	return (
		<>
			<div className="modal-box bg-base-200 flex max-h-[80vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title={
						<span className="flex items-center gap-2">
							<FiCode size={16} />
							<span>Direct Workflow Tool arguments</span>
						</span>
					}
					description={title}
					onClose={() => {
						requestClose();
					}}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					{schema === false ? (
						<p className="text-base-content/70 text-sm">This direct Workflow Tool does not accept arguments.</p>
					) : (
						<>
							<p className="text-base-content/70 text-xs">
								Arguments are sent to this direct Workflow operation. The backend validates the accepted target and
								arguments during preparation.
							</p>

							<div className="flex flex-wrap justify-end gap-2">
								{example !== undefined ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											setRawArguments(JSON.stringify(example, null, 2));
											setParseError(undefined);
										}}
									>
										Use example
									</button>
								) : null}
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									onClick={() => {
										setRawArguments('');
										setParseError(undefined);
									}}
								>
									<FiRotateCcw size={13} />
									Clear arguments
								</button>
							</div>

							<textarea
								ref={editorRef}
								data-disable-chat-shortcuts="true"
								className={`textarea min-h-56 w-full rounded-xl font-mono text-xs ${
									parseError ? 'textarea-error' : ''
								}`}
								value={rawArguments}
								onChange={event => {
									setRawArguments(event.currentTarget.value);
									setParseError(undefined);
								}}
								placeholder={isJSONObject(schema) ? '{\n  "argument": "value"\n}' : 'JSON value'}
								spellCheck={false}
								aria-invalid={parseError ? true : undefined}
							/>

							{parseError ? (
								<p className="text-error text-xs" role="alert">
									{parseError}
								</p>
							) : null}
						</>
					)}
				</div>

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
					<button type="button" className="btn btn-primary rounded-xl" onClick={save}>
						Save
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</>
	);
}

export function WorkflowDirectOperationSettingsModal(props: WorkflowDirectOperationSettingsModalProps) {
	if (!props.isOpen) {
		return null;
	}

	return (
		<ModalDialog isOpen onClose={props.onClose}>
			<WorkflowDirectOperationSettingsModalContent key={props.title} {...props} />
		</ModalDialog>
	);
}
