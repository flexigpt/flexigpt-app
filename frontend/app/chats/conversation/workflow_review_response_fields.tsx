import { useEffect, useMemo, useRef } from 'react';

import {
	getJSONObject,
	getPropertiesFromJSONSchema,
	getRequiredFromJSONSchema,
	jsonPointerValue,
	withJSONPointerValue,
} from '@/appsdk/app/lib/jsonschema_utils';
import { Dropdown } from '@/appsdk/app/components/patterns/dropdown';

import { decodeWorkflowSessionOpaqueJSON } from '@/appsdk/sessions/lib/opaque_json';
import { workflowInputJSON } from '@/appsdk/sessions/components/workflowcomposer/workflow_input';

interface ReviewResponseField {
	path: string;
	label: string;
	description?: string;
	type?: string;
	required: boolean;
}

interface WorkflowReviewResponseFieldsProps {
	schema: unknown;
	rawValue: string;
	focusRequest: number;
	onRawValueChange: (value: string) => void;
}

type BooleanResponseChoice = '' | 'true' | 'false';

const BOOLEAN_RESPONSE_ITEMS: Record<BooleanResponseChoice, { isEnabled: boolean; displayName: string }> = {
	'': { isEnabled: true, displayName: 'Not supplied' },
	true: { isEnabled: true, displayName: 'True' },
	false: { isEnabled: true, displayName: 'False' },
};

function pointerSegment(value: string): string {
	return value.replaceAll('~', '~0').replaceAll('/', '~1');
}

function fieldsFromSchema(schema: unknown, path = '', parentLabel = ''): ReviewResponseField[] {
	const object = getJSONObject(schema);
	const properties = getPropertiesFromJSONSchema(schema);
	const required = new Set(getRequiredFromJSONSchema(schema));

	if (!object || !properties || Object.keys(properties).length === 0) {
		const type = typeof object?.['type'] === 'string' ? object['type'] : undefined;
		const title = typeof object?.['title'] === 'string' ? object['title'].trim() : '';

		return [
			{
				path,
				label: title || parentLabel || 'Response',
				description: typeof object?.['description'] === 'string' ? object['description'] : undefined,
				type,
				required: path === '' ? required.size > 0 : false,
			},
		];
	}

	return Object.entries(properties).flatMap(([key, value]) => {
		const property = getJSONObject(value);
		const title = typeof property?.['title'] === 'string' ? property['title'].trim() : '';
		const label = title || key;
		const nextPath = `${path}/${pointerSegment(key)}`;

		if (getPropertiesFromJSONSchema(value)) {
			return fieldsFromSchema(value, nextPath, parentLabel ? `${parentLabel} · ${label}` : label);
		}

		return [
			{
				path: nextPath,
				label: parentLabel ? `${parentLabel} · ${label}` : label,
				description: typeof property?.['description'] === 'string' ? property['description'] : undefined,
				type: typeof property?.['type'] === 'string' ? property['type'] : undefined,
				required: required.has(key),
			},
		];
	});
}

function responseDraft(rawValue: string): unknown {
	try {
		return JSON.parse(rawValue);
	} catch {
		return rawValue.trim() ? rawValue : undefined;
	}
}

export function WorkflowReviewResponseFields({
	schema,
	rawValue,
	focusRequest,
	onRawValueChange,
}: WorkflowReviewResponseFieldsProps) {
	const refs = useRef(new Map<string, HTMLElement | null>());
	const decodedSchema = decodeWorkflowSessionOpaqueJSON(schema);
	const fields = useMemo(() => fieldsFromSchema(decodedSchema), [decodedSchema]);

	useEffect(() => {
		if (focusRequest === 0) {
			return;
		}

		refs.current.get(fields[0]?.path ?? '')?.focus();
	}, [fields, focusRequest]);

	if (!getJSONObject(decodedSchema) || fields.length === 0) {
		return null;
	}

	const setValue = (field: ReviewResponseField, nextValue: unknown) => {
		const next = withJSONPointerValue(responseDraft(rawValue), field.path, nextValue);
		onRawValueChange(workflowInputJSON(next));
	};

	const register = (path: string) => (element: HTMLElement | null) => {
		refs.current.set(path, element);
	};

	return (
		<section className="space-y-3" aria-label="Response fields">
			<div>
				<h3 className="text-sm font-medium">Response fields</h3>
				<p className="text-base-content/60 mt-1 text-xs">
					The owning response or Workflow validates values when it admits them.
				</p>
			</div>

			{fields.map(field => {
				const value = jsonPointerValue(responseDraft(rawValue), field.path);

				if (field.type === 'boolean') {
					return (
						<label key={field.path} className="block">
							<span className="text-sm font-medium">
								{field.label}
								{field.required ? ' required' : ''}
							</span>
							<div className="mt-1">
								<Dropdown<BooleanResponseChoice>
									dropdownItems={BOOLEAN_RESPONSE_ITEMS}
									orderedKeys={['', 'true', 'false']}
									selectedKey={(value === true ? 'true' : value === false ? 'false' : '') as BooleanResponseChoice}
									onChange={choice => {
										setValue(field, choice === '' ? undefined : choice === 'true');
									}}
									triggerRef={register(field.path)}
									title={`Choose ${field.label}`}
									filterDisabled={false}
								/>
							</div>
							{field.description ? (
								<span className="text-base-content/60 mt-1 block text-xs">{field.description}</span>
							) : null}
						</label>
					);
				}

				if (field.type === 'number' || field.type === 'integer' || field.type === 'string') {
					return (
						<label key={field.path} className="block">
							<span className="text-sm font-medium">
								{field.label}
								{field.required ? ' required' : ''}
							</span>
							<input
								ref={register(field.path)}
								type={field.type === 'string' ? 'text' : 'number'}
								step={field.type === 'integer' ? 1 : 'any'}
								className="input mt-1 w-full rounded-xl"
								value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
								onChange={event => {
									const next = event.currentTarget.value;
									setValue(field, next === '' ? undefined : field.type === 'string' ? next : Number(next));
								}}
							/>
							{field.description ? (
								<span className="text-base-content/60 mt-1 block text-xs">{field.description}</span>
							) : null}
						</label>
					);
				}

				return (
					<label key={field.path} className="block">
						<span className="text-sm font-medium">
							{field.label}
							{field.required ? ' required' : ''}
						</span>
						<textarea
							ref={register(field.path)}
							className="textarea mt-1 min-h-24 w-full rounded-xl font-mono text-xs"
							value={value === undefined ? '' : workflowInputJSON(value)}
							onChange={event => {
								const next = event.currentTarget.value;
								if (!next.trim()) {
									setValue(field, undefined);
									return;
								}

								try {
									setValue(field, JSON.parse(next));
								} catch {
									setValue(field, next);
								}
							}}
							spellCheck={false}
						/>
						{field.description ? (
							<span className="text-base-content/60 mt-1 block text-xs">{field.description}</span>
						) : null}
					</label>
				);
			})}
		</section>
	);
}
