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
	jsonPointerValue,
	withJSONPointerValue,
} from '@/lib/jsonschema_utils';
import { omitManyKeys } from '@/lib/obj_utils';

import { Dropdown } from '@/components/dropdown';
import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import { workflowHasPrimaryTextDestination } from '@/chats/workflowsession/workflow_input';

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

const BOOLEAN_FIELD_ITEMS: Record<BooleanFieldChoice, { isEnabled: boolean; displayName: string }> = {
	[BooleanFieldChoice.Omitted]: { isEnabled: true, displayName: 'Not supplied' },
	[BooleanFieldChoice.True]: { isEnabled: true, displayName: 'True' },
	[BooleanFieldChoice.False]: { isEnabled: true, displayName: 'False' },
};

function propertyDefinitions(description?: WorkflowEntryInput): PropertyDefinition[] {
	const primary = description?.primaryTextDestination;
	const fields = (
		schemaValue: unknown,
		path: string,
		key: string,
		required: boolean,
		parentTitle?: string
	): PropertyDefinition[] => {
		if (primary !== undefined && primary !== null && path === primary) {
			return [];
		}

		const schema = getJSONObject(schemaValue);
		const properties = getPropertiesFromJSONSchema(schemaValue);
		const requiredKeys = new Set(getRequiredFromJSONSchema(schemaValue));
		const declaredTitle = schema?.['title'];
		const ownTitle = typeof declaredTitle === 'string' && declaredTitle.trim() ? declaredTitle : key || 'Input';
		const title = parentTitle ? `${parentTitle} · ${ownTitle}` : ownTitle;

		if (properties && Object.keys(properties).length > 0) {
			return Object.entries(properties).flatMap(([propertyKey, property]) =>
				fields(
					property,
					`${path}${propertyPath(propertyKey)}`,
					propertyKey,
					requiredKeys.has(propertyKey),
					path === '' ? undefined : title
				)
			);
		}

		const type = schema?.['type'];
		const fieldDescription = schema?.['description'];
		return [
			{
				key,
				path,
				root: path === '',
				type: typeof type === 'string' ? type : undefined,
				title,
				description: typeof fieldDescription === 'string' ? fieldDescription : undefined,
				required,
			},
		];
	};

	return fields(description?.schema, '', '', description?.required === true);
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
	const fieldRefs = useRef(new Map<string, HTMLElement | null>());
	const jsonInputRef = useRef<HTMLTextAreaElement | null>(null);

	if (!isOpen) {
		return null;
	}

	const updateField = (field: PropertyDefinition, next: unknown) => {
		onChange(withJSONPointerValue(value, field.path, next));
	};

	const unavailable =
		state === UIWorkflowAdditionalInputState.Unavailable || state === UIWorkflowAdditionalInputState.Loading;
	const rootField = preparation?.fields.find(field => field.path === '');
	const displayError = error ?? rootField?.message;

	const registerField = (path: string) => (element: HTMLElement | null) => {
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
			const field = path === undefined ? undefined : fieldRefs.current.get(path);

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
									const fieldValue = jsonPointerValue(value, field.path);
									const preparedField = preparation?.fields.find(candidate => candidate.path === field.path);
									const fieldError =
										preparedField?.state === WorkflowAdditionalInputFieldState.Missing ||
										preparedField?.state === WorkflowAdditionalInputFieldState.Invalid
											? (preparedField.message ?? 'This value needs correction.')
											: undefined;
									const common = (
										<>
											<span className="flex items-center justify-between gap-2 text-sm font-medium">
												<span>
													{field.title}
													{field.required ? ' required' : ''}
												</span>
												<button
													type="button"
													className="btn btn-ghost btn-xs rounded-lg"
													onClick={() => {
														setStructuredDrafts(previous => omitManyKeys(previous, [field.path]));
														updateField(field, undefined);
													}}
												>
													Not supplied
												</button>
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
											<label key={field.path} className="block">
												{common}
												<div className="mt-2">
													<Dropdown<BooleanFieldChoice>
														dropdownItems={BOOLEAN_FIELD_ITEMS}
														orderedKeys={[
															BooleanFieldChoice.Omitted,
															BooleanFieldChoice.True,
															BooleanFieldChoice.False,
														]}
														selectedKey={
															fieldValue === true
																? BooleanFieldChoice.True
																: fieldValue === false
																	? BooleanFieldChoice.False
																	: BooleanFieldChoice.Omitted
														}
														onChange={choice => {
															updateField(
																field,
																choice === BooleanFieldChoice.Omitted ? undefined : choice === BooleanFieldChoice.True
															);
														}}
														triggerRef={registerField(field.path)}
														title={`Choose ${field.title}`}
														filterDisabled={false}
													/>
												</div>
											</label>
										);
									}

									const numeric = field.type === UIWorkflowJSONType.Number || field.type === UIWorkflowJSONType.Integer;
									if (numeric || field.type === UIWorkflowJSONType.String) {
										return (
											<label key={field.path} className="block">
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
															setStructuredDrafts({});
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
											setStructuredDrafts({});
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
