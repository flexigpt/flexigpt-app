import type { SubmitEventHandler } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalField } from '@/appsdk/app/components/modal/modal_field';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { useModalDialogController } from '@/appsdk/app/components/modal/use_dialog_controller';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';

interface ManagementPluginCreateModalProps {
	isOpen: boolean;
	title: string;
	entityLabel: string;
	onClose: () => void;
	onSubmit: (slug: string, displayName: string, description?: string) => Promise<void>;
	existingSlugs: readonly string[];
	existingDisplayNames?: readonly string[];
	failureMessage: string;
}

interface PluginFormData {
	slug: string;
	displayName: string;
	description: string;
}

interface PluginValidationErrors {
	slug?: string;
	displayName?: string;
}

const EMPTY_FORM: PluginFormData = {
	slug: '',
	displayName: '',
	description: '',
};

function normalizePluginSlugInput(value: string): string {
	return value
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, '-')
		.replaceAll(/-+/g, '-')
		.replaceAll(/^-|-$/g, '')
		.slice(0, 64);
}

function normalizeIdentity(value: string): string {
	return value.trim().toLowerCase();
}

function validateSlug(slug: string): string | undefined {
	const trimmed = slug.trim();
	if (!trimmed) {
		return 'Slug is required.';
	}
	if (trimmed.length > 64) {
		return 'Slug must be at most 64 characters.';
	}
	if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(trimmed)) {
		return 'Slug must start with a letter, and contain only letters, numbers, and "-".';
	}
	return undefined;
}

function validatePluginForm(
	formData: PluginFormData,
	existingSlugs: readonly string[],
	existingDisplayNames: readonly string[]
): PluginValidationErrors {
	const errors: PluginValidationErrors = {};
	const slug = formData.slug.trim();
	const displayName = formData.displayName.trim();

	if (!slug) {
		errors.slug = 'This field is required.';
	} else {
		const slugError = validateSlug(slug);
		if (slugError) {
			errors.slug = slugError;
		} else if (existingSlugs.some(existing => normalizeIdentity(existing) === normalizeIdentity(slug))) {
			errors.slug = 'Slug already in use.';
		}
	}

	if (!displayName) {
		errors.displayName = 'This field is required.';
	} else if (existingDisplayNames.some(existing => normalizeIdentity(existing) === normalizeIdentity(displayName))) {
		errors.displayName = `${formData.displayName.trim()} is already used by another plugin.`;
	}

	return errors;
}

function ManagementPluginCreateModalContent({
	title,
	entityLabel,
	onSubmit,
	existingSlugs,
	existingDisplayNames = [],
	failureMessage,
}: ManagementPluginCreateModalProps) {
	const [formData, setFormData] = useState<PluginFormData>(EMPTY_FORM);
	const [touched, setTouched] = useState<Partial<Record<keyof PluginFormData, boolean>>>({});
	const [submitted, setSubmitted] = useState(false);
	const [submitError, setSubmitError] = useState('');
	const [isSubmitting, setIsSubmitting] = useState(false);
	const submittingRef = useRef(false);
	const slugInputRef = useRef<HTMLInputElement | null>(null);

	const slugID = useId();
	const displayNameID = useId();
	const descriptionID = useId();

	const validationErrors = useMemo(
		() => validatePluginForm(formData, existingSlugs, existingDisplayNames),
		[existingDisplayNames, existingSlugs, formData]
	);

	const { requestClose, unmountingRef } = useModalDialogController();

	useEffect(() => {
		const frame = window.requestAnimationFrame(() => {
			slugInputRef.current?.focus({ preventScroll: true });
		});

		return () => {
			window.cancelAnimationFrame(frame);
		};
	}, []);

	const updateField = (field: keyof PluginFormData, value: string) => {
		const nextValue = field === 'slug' ? normalizePluginSlugInput(value) : value;

		setFormData(previous => ({ ...previous, [field]: nextValue }));
		if (submitError) {
			setSubmitError('');
		}
	};

	const markTouched = (field: keyof PluginFormData) => {
		setTouched(previous => ({ ...previous, [field]: true }));
	};

	const visibleError = (field: keyof PluginValidationErrors): string | undefined =>
		submitted || touched[field] ? validationErrors[field] : undefined;

	const handleSubmit: SubmitEventHandler<HTMLFormElement> = async event => {
		event.preventDefault();
		event.stopPropagation();

		if (isSubmitting || submittingRef.current) {
			return;
		}

		setSubmitted(true);
		setSubmitError('');

		if (Object.keys(validationErrors).length > 0) {
			return;
		}

		const slug = formData.slug.trim();
		const displayName = formData.displayName.trim();
		const description = formData.description.trim();

		setIsSubmitting(true);
		submittingRef.current = true;
		try {
			await onSubmit(slug, displayName, description || undefined);
			if (!unmountingRef.current) {
				requestClose(true);
			}
		} catch (error) {
			if (!unmountingRef.current) {
				setSubmitError(getErrorMessage(error, failureMessage));
			}
		} finally {
			submittingRef.current = false;
			if (!unmountingRef.current) {
				setIsSubmitting(false);
			}
		}
	};

	return (
		<ModalPanelLayout>
			<form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" aria-busy={isSubmitting}>
				<ModalHeader
					title={<span id={`${displayNameID}-modal-title`}>{title}</span>}
					description={`Create a custom ${entityLabel.toLowerCase()} container.`}
					onClose={() => {
						requestClose();
					}}
					closeDisabled={isSubmitting}
				/>

				<ModalBodyLayout>
					{submitError ? (
						<div className="alert alert-error rounded-2xl text-sm" role="alert">
							<LuCircleAlert className="shrink-0" size={14} />
							<span className="wrap-break-word">{submitError}</span>
						</div>
					) : null}

					<ModalField
						label="Plugin Slug"
						htmlFor={slugID}
						required
						hint="Lower-case, URL-friendly identifier."
						error={visibleError('slug')}
					>
						<input
							id={slugID}
							ref={slugInputRef}
							type="text"
							className={`input w-full rounded-xl ${visibleError('slug') ? 'input-error' : ''}`}
							value={formData.slug}
							onChange={event => {
								updateField('slug', event.currentTarget.value);
							}}
							autoCapitalize="none"
							onBlur={() => {
								markTouched('slug');
							}}
							placeholder="my-custom-plugin"
							spellCheck="false"
							autoComplete="off"
							disabled={isSubmitting}
							aria-invalid={Boolean(visibleError('slug'))}
						/>
					</ModalField>

					<ModalField label="Display Name" htmlFor={displayNameID} required error={visibleError('displayName')}>
						<input
							id={displayNameID}
							type="text"
							className={`input w-full rounded-xl ${visibleError('displayName') ? 'input-error' : ''}`}
							value={formData.displayName}
							onChange={event => {
								updateField('displayName', event.currentTarget.value);
							}}
							onBlur={() => {
								markTouched('displayName');
							}}
							spellCheck="false"
							autoComplete="off"
							disabled={isSubmitting}
							aria-invalid={Boolean(visibleError('displayName'))}
						/>
					</ModalField>

					<ModalField label="Description" htmlFor={descriptionID} align="start">
						<textarea
							id={descriptionID}
							className="textarea min-h-24 w-full rounded-xl"
							value={formData.description}
							onChange={event => {
								updateField('description', event.currentTarget.value);
							}}
							spellCheck="false"
							disabled={isSubmitting}
						/>
					</ModalField>
				</ModalBodyLayout>

				<ModalActions>
					<button
						type="button"
						className="btn bg-base-300 rounded-xl"
						onClick={() => {
							requestClose();
						}}
						disabled={isSubmitting}
					>
						Cancel
					</button>
					<button
						type="submit"
						className="btn btn-primary rounded-xl"
						disabled={Object.keys(validationErrors).length > 0 || isSubmitting}
					>
						{isSubmitting ? 'Creating...' : 'Create'}
					</button>
				</ModalActions>
			</form>
		</ModalPanelLayout>
	);
}

export function ManagementPluginCreateModal(props: ManagementPluginCreateModalProps) {
	if (!props.isOpen) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen={props.isOpen} onClose={props.onClose} blockCancel>
			<ManagementPluginCreateModalContent key={`${props.entityLabel}:create-plugin`} {...props} />
		</ModalDialogLayout>
	);
}
