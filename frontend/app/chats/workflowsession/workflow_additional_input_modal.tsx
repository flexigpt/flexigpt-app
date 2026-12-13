import { useId, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiCode, FiRotateCcw } from 'react-icons/fi';

import type { WorkflowAdditionalInputPreparation, WorkflowEntryInput } from '@/spec/session/workflow_base';
import { UIWorkflowAdditionalInputState, UIWorkflowJSONType } from '@/spec/session/ui_workflow';
import { WorkflowAdditionalInputFieldState } from '@/spec/session/workflow_base';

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

import {
	isWorkflowInputRecord,
	workflowHasPrimaryTextDestination,
	workflowPrimaryTextProperty,
} from '@/chats/workflowsession/workflow_input';

interface WorkflowAdditionalInputModalProps {
	isOpen: boolean;
	description?: WorkflowEntryInput;
	value: unknown;
	rawValue: string;
	state: UIWorkflowAdditionalInputState;
	error?: string;
	preparation?: WorkflowAdditionalInputPreparation;
	onChange: (value: unknown) => void;
	onRawChange: (value: string) => void;
	onReset: () => void;
	onRetry: () => Promise<void>;
	onClose: () => void;
	onDone: () => Promise<WorkflowAdditionalInputPreparation | undefined>;
}

interface PropertyDefinition {
	key: string;
	path: string;
	root?: boolean;
	type?: string;
	title: string;
	description?: string;
	required: boolean;
}

function propertyPath(key: string): string {
	return `/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
}

enum BooleanFieldChoice {
	Omitted = '',
	True = 'true',
	False = 'false',
}

function propertyDefinitions(description?: WorkflowEntryInput): PropertyDefinition[] {
	if (description?.primaryTextDestination === '') {
		return [];
	}

	const properties = getPropertiesFromJSONSchema(description?.schema);

	if (!properties) {
		const schema = getJSONObject(description?.schema);
		const type = schema?.['type'];
		const title = schema?.['title'];
		const fieldDescription = schema?.['description'];

		if (!schema) {
			return [];
		}

		return [
			{
				key: '',
				path: '',
				root: true,
				type: typeof type === 'string' ? type : undefined,
				title: typeof title === 'string' && title.trim() ? title : 'Input',
				description: typeof fieldDescription === 'string' ? fieldDescription : undefined,
				required: description?.required === true,
			},
		];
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
				path: propertyPath(key),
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
	preparation,
	onChange,
	onRawChange,
	onReset,
	onRetry,
	onClose,
	onDone,
}: WorkflowAdditionalInputModalProps) {
	const jsonID = useId();
	const properties = useMemo(() => propertyDefinitions(description), [description]);
	const [isChecking, setIsChecking] = useState(false);
	const [structuredDrafts, setStructuredDrafts] = useState<Record<string, string>>({});
	const fieldRefs = useRef(new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>());
	const jsonInputRef = useRef<HTMLTextAreaElement | null>(null);

	if (!isOpen) {
		return null;
	}

	const updateField = (field: PropertyDefinition, next: unknown) => {
		if (field.root) {
			onChange(next);
			return;
		}

		let record: Record<string, unknown> = isJSONObject(value) ? { ...value } : {};

		if (next === undefined) {
			record = omitManyKeys(record, [field.key]);
		} else {
			record = {
				...record,
				[field.key]: next,
			};
		}
		onChange(record);
	};

	const unavailable =
		state === UIWorkflowAdditionalInputState.Unavailable || state === UIWorkflowAdditionalInputState.Loading;
	const rootField = preparation?.fields.find(field => field.path === '');
	const displayError = rootField?.message ?? error;

	const registerField =
		(path: string) => (element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null) => {
			if (element) {
				fieldRefs.current.set(path, element);
			} else {
				fieldRefs.current.delete(path);
			}
		};

	const handleDone = async () => {
		if (isChecking) {
			return;
		}

		setIsChecking(true);
		try {
			const next = await onDone();
			if (!next) {
				return;
			}
			if (next.valid) {
				onClose();
				return;
			}

			const path = next.firstErrorPath ?? next.missingFieldPaths?.[0] ?? next.invalidFieldPaths?.[0];
			const field = path ? fieldRefs.current.get(path) : undefined;

			if (field) {
				field.focus();
				return;
			}

			jsonInputRef.current?.focus();
		} finally {
			setIsChecking(false);
		}
	};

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
							{workflowHasPrimaryTextDestination(description) ? (
								<p className="text-base-content/70 text-xs">
									The main composer supplies the declared primary text input.
								</p>
							) : null}

							<section className="space-y-3" aria-label="Business input fields">
								{properties.map(field => {
									const record = isWorkflowInputRecord(value) ? value : {};
									const fieldValue = field.root ? value : record[field.key];
									const preparedField = preparation?.fields.find(candidate => candidate.path === field.path);
									const fieldError =
										preparedField?.state === WorkflowAdditionalInputFieldState.Missing ||
										preparedField?.state === WorkflowAdditionalInputFieldState.Invalid
											? (preparedField.message ?? 'This value needs correction.')
											: undefined;
									const common = (
										<>
											<span className="text-sm font-medium">
												{field.title}
												{field.required ? ' required' : ''}
											</span>
											{fieldError ? (
												<span className="text-error mt-1 block text-xs" role="alert">
													{fieldError}
												</span>
											) : null}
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
													ref={registerField(field.path)}
													className={`select mt-2 w-full rounded-xl ${fieldError ? 'select-error' : ''}`}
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
													aria-invalid={fieldError ? true : undefined}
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
													type={numeric ? 'number' : 'text'}
													step={field.type === UIWorkflowJSONType.Integer ? 1 : 'any'}
													ref={registerField(field.path)}
													className={`input mt-2 w-full rounded-xl ${fieldError ? 'input-error' : ''}`}
													value={
														typeof fieldValue === 'string' || typeof fieldValue === 'number' ? String(fieldValue) : ''
													}
													onChange={event => {
														const raw = event.currentTarget.value;
														updateField(field, numeric ? (raw === '' ? undefined : Number(raw)) : raw);
													}}
													aria-invalid={fieldError ? true : undefined}
												/>
											</label>
										);
									}

									const structuredValue =
										structuredDrafts[field.path] ??
										(fieldValue === undefined ? '' : JSON.stringify(fieldValue, null, 2));

									return (
										<label key={field.path} className="block">
											{common}
											<textarea
												ref={registerField(field.path)}
												className={`textarea mt-2 min-h-28 w-full rounded-xl font-mono text-xs ${
													fieldError ? 'textarea-error' : ''
												}`}
												value={structuredValue}
												onChange={event => {
													const raw = event.currentTarget.value;
													setStructuredDrafts(previous => ({
														...previous,
														[field.path]: raw,
													}));

													if (!raw.trim()) {
														updateField(field, undefined);
														return;
													}

													try {
														updateField(field, JSON.parse(raw));
													} catch {
														// The backend reports the authoritative input error.
														updateField(field, raw);
													}
												}}
												placeholder="Enter the structured value."
												spellCheck={false}
												aria-invalid={fieldError ? true : undefined}
											/>
										</label>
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
													setStructuredDrafts({});
													onReset();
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
											onRawChange(event.currentTarget.value);
										}}
										placeholder="Blank omits the value. JSON null is an explicit value."
										spellCheck={false}
										aria-invalid={displayError ? true : undefined}
									/>
								</section>
							) : (
								<button
									type="button"
									className="btn btn-ghost btn-sm rounded-xl"
									onClick={() => {
										setStructuredDrafts({});
										onReset();
									}}
								>
									<FiRotateCcw size={13} />
									Reset to defaults
								</button>
							)}
						</>
					)}

					<div>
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
					<button
						type="button"
						className="btn btn-primary rounded-xl"
						disabled={unavailable || isChecking}
						onClick={() => {
							void handleDone();
						}}
					>
						<FiCheck size={14} />
						{isChecking ? 'Checking…' : 'Done'}
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
