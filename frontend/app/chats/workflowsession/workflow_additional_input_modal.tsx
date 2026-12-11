import { useId, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiCode, FiRotateCcw } from 'react-icons/fi';

import type { UIWorkflowAdditionalInputValidation } from '@/spec/session/ui_workflow';
import type { WorkflowEntryInput } from '@/spec/session/workflow_base';
import { UIWorkflowAdditionalInputState, UIWorkflowJSONType } from '@/spec/session/ui_workflow';

import {
	buildExampleFromDraft7Schema,
	getJSONObject,
	getPropertiesFromJSONSchema,
	getRequiredFromJSONSchema,
	isJSONObject,
} from '@/lib/jsonschema_utils';
import { omitManyKeys } from '@/lib/obj_utils';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import { isWorkflowInputRecord, workflowPrimaryTextProperty } from '@/chats/workflowsession/workflow_input';

interface WorkflowAdditionalInputModalProps {
	isOpen: boolean;
	description?: WorkflowEntryInput;
	value: unknown;
	rawValue: string;
	state: UIWorkflowAdditionalInputState;
	error?: string;
	onChange: (value: unknown) => void;
	onRawChange: (value: string) => void;
	onValidate: () => UIWorkflowAdditionalInputValidation;
	onReset: () => void;
	onRetry: () => Promise<void>;
	onClose: () => void;
}

interface PropertyDefinition {
	key: string;
	type?: string;
	title: string;
	description?: string;
	required: boolean;
}

enum BooleanFieldChoice {
	Omitted = '',
	True = 'true',
	False = 'false',
}

function propertyDefinitions(description?: WorkflowEntryInput): PropertyDefinition[] {
	const properties = getPropertiesFromJSONSchema(description?.schema);
	if (!properties) {
		return [];
	}

	const primaryProperty = workflowPrimaryTextProperty(description);
	const required = new Set(getRequiredFromJSONSchema(description?.schema));

	return Object.entries(properties)
		.filter(([key]) => key !== primaryProperty)
		.map(([key, value]) => {
			const property = getJSONObject(value);
			const propertyType = property?.['type'];
			const title = property?.['title'];
			const fieldDescription = property?.['description'];

			return {
				key,
				type: typeof propertyType === 'string' ? propertyType : undefined,
				title: typeof title === 'string' && title.trim() ? title : key,
				description: typeof fieldDescription === 'string' ? fieldDescription : undefined,
				required: required.has(key),
			};
		});
}

function stateSummary(state: UIWorkflowAdditionalInputState): string {
	switch (state) {
		case UIWorkflowAdditionalInputState.Incomplete:
			return 'Required values are missing.';
		case UIWorkflowAdditionalInputState.Invalid:
			return 'The current value needs correction.';
		case UIWorkflowAdditionalInputState.Defaulted:
			return 'Using defaults.';
		case UIWorkflowAdditionalInputState.Edited:
			return 'Edited.';
		case UIWorkflowAdditionalInputState.Optional:
			return 'Optional values are available.';
		case UIWorkflowAdditionalInputState.Loading:
			return 'Loading Workflow input requirements.';
		case UIWorkflowAdditionalInputState.Unavailable:
			return 'Workflow input requirements are unavailable.';
		default:
			return 'Review Workflow input before starting.';
	}
}

export function WorkflowAdditionalInputModal({
	isOpen,
	description,
	value,
	rawValue,
	state,
	error,
	onChange,
	onRawChange,
	onValidate,
	onReset,
	onRetry,
	onClose,
}: WorkflowAdditionalInputModalProps) {
	const jsonID = useId();
	const jsonInputRef = useRef<HTMLTextAreaElement | null>(null);
	const errorRef = useRef<HTMLDivElement | null>(null);
	const fieldRefs = useRef(new Map<string, HTMLInputElement | HTMLSelectElement>());
	const [validationError, setValidationError] = useState<string>();
	const properties = useMemo(() => propertyDefinitions(description), [description]);

	if (!isOpen) {
		return null;
	}

	const updateField = (field: PropertyDefinition, next: unknown) => {
		let record: Record<string, unknown> = isJSONObject(value) ? { ...value } : {};
		if (next === undefined) {
			record = omitManyKeys(record, [field.key]);
		} else {
			Object.defineProperty(record, field.key, {
				value: next,
				enumerable: true,
				configurable: true,
				writable: true,
			});
		}
		setValidationError(undefined);
		onChange(record);
	};

	const done = () => {
		const result = onValidate();
		if (
			result.state === UIWorkflowAdditionalInputState.Incomplete ||
			result.state === UIWorkflowAdditionalInputState.Invalid ||
			result.state === UIWorkflowAdditionalInputState.Unavailable ||
			result.state === UIWorkflowAdditionalInputState.Loading
		) {
			setValidationError(result.error ?? stateSummary(result.state));
			const field = result.invalidProperty ? fieldRefs.current.get(result.invalidProperty) : undefined;
			(field ?? jsonInputRef.current ?? errorRef.current)?.focus();
			return;
		}
		setValidationError(undefined);
		onClose();
	};

	const displayError = error ?? validationError;
	const unavailable =
		state === UIWorkflowAdditionalInputState.Unavailable || state === UIWorkflowAdditionalInputState.Loading;

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader title="Additional input" description={stateSummary(state)} onClose={onClose} />

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					{unavailable ? (
						<div className="space-y-3 text-sm">
							<p>{stateSummary(state)}</p>
							<button
								type="button"
								className="btn btn-sm rounded-xl"
								onClick={() => {
									void onRetry();
								}}
								disabled={state === UIWorkflowAdditionalInputState.Loading}
							>
								Refresh Workflow requirements
							</button>
						</div>
					) : (
						<>
							{description?.primaryTextDestination ? (
								<p className="text-base-content/70 text-xs">
									The main composer supplies the declared primary text input.
								</p>
							) : null}

							<section className="space-y-3" aria-label="Business input fields">
								{properties.map(field => {
									const record = isWorkflowInputRecord(value) ? value : {};
									const fieldValue = record[field.key];
									const common = (
										<>
											<span className="text-sm font-medium">
												{field.title}
												{field.required ? ' required' : ''}
											</span>
											{field.description ? (
												<span className="text-base-content/70 mt-1 block text-xs">{field.description}</span>
											) : null}
										</>
									);

									if (field.type === UIWorkflowJSONType.Boolean) {
										return (
											<label key={field.key} className="block">
												{common}
												<select
													ref={element => {
														if (element) {
															fieldRefs.current.set(field.key, element);
														} else {
															fieldRefs.current.delete(field.key);
														}
													}}
													className="select mt-2 w-full rounded-xl"
													value={
														fieldValue === true
															? BooleanFieldChoice.True
															: fieldValue === false
																? BooleanFieldChoice.False
																: BooleanFieldChoice.Omitted
													}
													onChange={event => {
														switch (event.currentTarget.value) {
															case 'true':
																updateField(field, true);
																break;
															case 'false':
																updateField(field, false);
																break;
															default:
																updateField(field, undefined);
														}
													}}
												>
													<option value={BooleanFieldChoice.Omitted}>Not supplied</option>
													<option value={BooleanFieldChoice.True}>True</option>
													<option value={BooleanFieldChoice.False}>False</option>
												</select>
											</label>
										);
									}

									const numeric = field.type === UIWorkflowJSONType.Number || field.type === UIWorkflowJSONType.Integer;
									if (numeric || field.type === UIWorkflowJSONType.String) {
										return (
											<label key={field.key} className="block">
												{common}
												<input
													ref={element => {
														if (element) {
															fieldRefs.current.set(field.key, element);
														} else {
															fieldRefs.current.delete(field.key);
														}
													}}
													type={numeric ? 'number' : 'text'}
													step={field.type === UIWorkflowJSONType.Integer ? 1 : 'any'}
													className="input mt-2 w-full rounded-xl"
													value={
														typeof fieldValue === 'string' || typeof fieldValue === 'number' ? String(fieldValue) : ''
													}
													onChange={event => {
														const raw = event.currentTarget.value;
														updateField(field, numeric ? (raw === '' ? undefined : Number(raw)) : raw);
													}}
												/>
											</label>
										);
									}

									return (
										<p key={field.key} className="text-base-content/70 text-xs">
											{field.title}: use JSON input to edit this structured value.
										</p>
									);
								})}
							</section>

							{description?.supportsJSON ? (
								<section className="space-y-2">
									<div className="flex flex-wrap items-center justify-between gap-2">
										<label htmlFor={jsonID} className="flex items-center gap-2 text-sm font-semibold">
											<FiCode size={14} />
											JSON input
										</label>
										<div className="flex gap-2">
											{isJSONObject(description.schema) ? (
												<button
													type="button"
													className="btn btn-ghost btn-xs rounded-lg"
													onClick={() => {
														if (isJSONObject(description.schema)) {
															onChange(buildExampleFromDraft7Schema(description.schema));
															setValidationError(undefined);
														}
													}}
												>
													Use example
												</button>
											) : null}
											<button
												type="button"
												className="btn btn-ghost btn-xs rounded-lg"
												onClick={() => {
													onReset();
													setValidationError(undefined);
												}}
											>
												<FiRotateCcw size={13} />
												Reset
											</button>
										</div>
									</div>
									<textarea
										id={jsonID}
										ref={jsonInputRef}
										className={`textarea min-h-48 w-full rounded-xl font-mono text-xs ${
											displayError ? 'textarea-error' : ''
										}`}
										value={rawValue}
										onChange={event => {
											setValidationError(undefined);
											onRawChange(event.currentTarget.value);
										}}
										placeholder="Blank omits the value. JSON null is an explicit value."
										spellCheck={false}
										aria-invalid={displayError ? true : undefined}
									/>
								</section>
							) : (
								<button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onReset}>
									<FiRotateCcw size={13} />
									Reset to defaults
								</button>
							)}
						</>
					)}

					<div ref={errorRef} tabIndex={-1}>
						{displayError ? (
							<div className="text-error flex items-start gap-2 text-xs" role="alert">
								<FiAlertTriangle className="shrink-0" size={13} />
								<span>{displayError}</span>
							</div>
						) : null}
					</div>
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
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
