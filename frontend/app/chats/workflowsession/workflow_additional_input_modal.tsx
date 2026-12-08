import { useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiCode, FiRotateCcw } from 'react-icons/fi';

import type { WorkflowSessionEntryInput } from '@/spec/workflowsession_catalog';
import { WorkflowSessionAdditionalInputState } from '@/spec/workflowsession_catalog';

import { buildExampleFromDraft7Schema, isJSONObject } from '@/lib/jsonschema_utils';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

interface WorkflowAdditionalInputModalProps {
	isOpen: boolean;
	description?: WorkflowSessionEntryInput;
	value: unknown;
	state: WorkflowSessionAdditionalInputState;
	error?: string;
	onChange: (value: unknown) => void;
	onError: (message?: string) => void;
	onReset: () => void;
	onClose: () => void;
}

interface PropertyDefinition {
	key: string;
	type?: string;
	title: string;
	description?: string;
	required: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function propertyDefinitions(description?: WorkflowSessionEntryInput): PropertyDefinition[] {
	if (!isRecord(description?.schema) || !isRecord(description.schema.properties)) {
		return [];
	}

	const required = new Set(
		Array.isArray(description.schema.required)
			? description.schema.required.filter((value): value is string => typeof value === 'string')
			: []
	);

	return Object.entries(description.schema.properties).map(([key, schema]) => {
		const property = isRecord(schema) ? schema : {};
		return {
			key,
			type: typeof property.type === 'string' ? property.type : undefined,
			title: typeof property.title === 'string' && property.title.trim() ? property.title : key,
			description: typeof property.description === 'string' ? property.description : undefined,
			required: required.has(key),
		};
	});
}

function initialRaw(value: unknown): string {
	if (value === undefined) {
		return '';
	}
	return JSON.stringify(value, null, 2);
}

function stateSummary(state: WorkflowSessionAdditionalInputState): string {
	switch (state) {
		case WorkflowSessionAdditionalInputState.Incomplete:
			return 'Required values are missing.';
		case WorkflowSessionAdditionalInputState.Invalid:
			return 'The current value is invalid.';
		case WorkflowSessionAdditionalInputState.Defaulted:
			return 'Using defaults.';
		case WorkflowSessionAdditionalInputState.Edited:
			return 'Edited.';
		case WorkflowSessionAdditionalInputState.Optional:
			return 'Optional values are available.';
		default:
			return '';
	}
}

export function WorkflowAdditionalInputModal({
	isOpen,
	description,
	value,
	state,
	error,
	onChange,
	onError,
	onReset,
	onClose,
}: WorkflowAdditionalInputModalProps) {
	const [raw, setRaw] = useState(() => initialRaw(value));
	const [localError, setLocalError] = useState<string>();
	const lastDescriptionRef = useRef<WorkflowSessionEntryInput | undefined>(undefined);
	const jsonInputRef = useRef<HTMLTextAreaElement | null>(null);
	const properties = useMemo(() => propertyDefinitions(description), [description]);

	useEffect(() => {
		if (lastDescriptionRef.current === description) {
			return;
		}
		lastDescriptionRef.current = description;
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
		setRaw(initialRaw(value));
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setLocalError(undefined);
	}, [description, value]);

	if (!isOpen || !description?.available) {
		return null;
	}

	const applyRaw = (nextRaw: string): boolean => {
		setRaw(nextRaw);
		if (!nextRaw.trim()) {
			onChange(undefined);
			onError(undefined);
			setLocalError(undefined);
			return true;
		}

		try {
			const nextValue = JSON.parse(nextRaw) as unknown;
			onChange(nextValue);
			onError(undefined);
			setLocalError(undefined);
			return true;
		} catch {
			const message = 'Additional input must contain valid JSON.';
			onError(message);
			setLocalError(message);
			return false;
		}
	};

	const updateField = (field: PropertyDefinition, next: unknown) => {
		const base = isRecord(value) ? structuredClone(value) : {};
		base[field.key] = next;
		const nextRaw = JSON.stringify(base, null, 2);
		void applyRaw(nextRaw);
	};

	const insertExample = () => {
		if (!isJSONObject(description.schema)) {
			return;
		}
		const example = buildExampleFromDraft7Schema(description.schema);
		void applyRaw(JSON.stringify(example, null, 2));
	};

	const done = () => {
		if (!applyRaw(raw)) {
			jsonInputRef.current?.focus();
			return;
		}

		if (
			state === WorkflowSessionAdditionalInputState.Incomplete ||
			state === WorkflowSessionAdditionalInputState.Invalid
		) {
			jsonInputRef.current?.focus();
			return;
		}
		onClose();
	};

	const displayError = localError ?? error;

	return (
		<ModalDialog isOpen={true} onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Additional input"
					description={stateSummary(state) || 'Review Workflow business input before starting.'}
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					{properties.length > 0 ? (
						<section className="space-y-3" aria-label="Business input fields">
							{properties.map(field => {
								const record = isRecord(value) ? value : {};
								const fieldValue = record[field.key];

								if (field.type === 'boolean') {
									return (
										<label key={field.key} className="border-base-300 flex items-center gap-3 rounded-xl border p-3">
											<input
												type="checkbox"
												className="checkbox"
												checked={fieldValue === true}
												onChange={event => {
													updateField(field, event.currentTarget.checked);
												}}
											/>
											<span className="min-w-0">
												<span className="block text-sm font-medium">
													{field.title}
													{field.required ? ' required' : ''}
												</span>
												{field.description ? (
													<span className="text-base-content/70 mt-1 block text-xs">{field.description}</span>
												) : null}
											</span>
										</label>
									);
								}

								if (field.type === 'number' || field.type === 'integer') {
									return (
										<label key={field.key} className="block">
											<span className="text-sm font-medium">
												{field.title}
												{field.required ? ' required' : ''}
											</span>
											{field.description ? (
												<span className="text-base-content/70 mt-1 block text-xs">{field.description}</span>
											) : null}
											<input
												type="number"
												className="input mt-2 w-full rounded-xl"
												value={typeof fieldValue === 'number' ? String(fieldValue) : ''}
												onChange={event => {
													const rawValue = event.currentTarget.value;
													updateField(field, rawValue === '' ? undefined : Number(rawValue));
												}}
											/>
										</label>
									);
								}

								if (field.type === 'string' || field.type === undefined) {
									return (
										<label key={field.key} className="block">
											<span className="text-sm font-medium">
												{field.title}
												{field.required ? ' required' : ''}
											</span>
											{field.description ? (
												<span className="text-base-content/70 mt-1 block text-xs">{field.description}</span>
											) : null}
											<input
												type="text"
												className="input mt-2 w-full rounded-xl"
												value={typeof fieldValue === 'string' ? fieldValue : ''}
												onChange={event => {
													updateField(field, event.currentTarget.value);
												}}
											/>
										</label>
									);
								}

								return null;
							})}
						</section>
					) : null}

					{description.supportsJSON ? (
						<section className="space-y-2">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<label
									htmlFor="workflow-additional-input-json"
									className="flex items-center gap-2 text-sm font-semibold"
								>
									<FiCode size={14} />
									JSON input
								</label>
								<div className="flex gap-2">
									{isJSONObject(description.schema) ? (
										<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={insertExample}>
											Use example
										</button>
									) : null}
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											onReset();
											setRaw(initialRaw(description.defaultValue));
											setLocalError(undefined);
										}}
									>
										<FiRotateCcw size={13} />
										Reset
									</button>
								</div>
							</div>
							<textarea
								id="workflow-additional-input-json"
								ref={jsonInputRef}
								className={`textarea min-h-48 w-full rounded-xl font-mono text-xs ${
									displayError ? 'textarea-error' : ''
								}`}
								value={raw}
								onChange={event => {
									setRaw(event.currentTarget.value);
									setLocalError(undefined);
									onError(undefined);
								}}
								onBlur={() => {
									void applyRaw(raw);
								}}
								placeholder={description.required ? '{\n  "field": "value"\n}' : 'Optional JSON input'}
								spellCheck={false}
							/>
							{displayError ? (
								<div className="text-error flex items-center gap-2 text-xs" role="alert">
									<FiAlertTriangle size={13} />
									<span>{displayError}</span>
								</div>
							) : null}
						</section>
					) : null}
				</div>

				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose}>
						Close
					</button>
					<button type="button" className="btn btn-primary rounded-xl" onClick={done}>
						<FiCheck size={14} />
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled={true} />
		</ModalDialog>
	);
}
