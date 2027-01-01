import type { RefObject } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LuArrowRight, LuCheck, LuEye, LuFileText, LuPlus, LuRefreshCw, LuX } from 'react-icons/lu';

import type { MenuStore } from '@ariakit/react';
import { MenuButton, MenuItem, useStoreState } from '@ariakit/react';
import { Link } from 'react-router';

import { skillAppAPI } from '@/appsdk/app/spec/appapi';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { SearchableMenuInput } from '@/appsdk/app/components/searchmenu/searchable_menu';
import {
	focusFirstSearchableMenuItem,
	rankSearchableItems,
	useSearchableMenuState,
} from '@/appsdk/app/components/searchmenu/searchable_menu_utils';

import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { SkillArgument } from '@/appsdk/skills/spec/skill';
import type { ComposerSkillCatalogItem } from '@/appsdk/skills/spec/skill_app_interface';
import { hasSkillTag, renderSkillTextOnly, skillCanRenderText } from '@/appsdk/skills/lib/render_only_skill';
import { skillDetailsSubjectFromComposerSkill } from '@/appsdk/skills/lib/skill_details_subject';
import { getSkillDisplayName, getSkillSourceLabel } from '@/appsdk/skills/lib/skill_label';
import { InstructionSourceDetailsModal } from '@/appsdk/skills/components/instruction_source_details_modal';
import { SkillDetailsModal } from '@/appsdk/skills/components/skill_details_modal';

import type { ReviewInstruction } from '@/codereviews/spec';
import { REVIEW_TEMPLATE_TAG } from '@/codereviews/spec';

interface ReviewInstructionPickerProps {
	store: MenuStore;
	buttonRef: RefObject<HTMLButtonElement | null>;
	selected: ReviewInstruction[];
	onChange: (instructions: ReviewInstruction[]) => void;
	disabled: boolean;
}

interface ArgumentRequest {
	item: ComposerSkillCatalogItem;
	fields: SkillArgument[];
}

export function ReviewInstructions({ store, buttonRef, selected, onChange, disabled }: ReviewInstructionPickerProps) {
	const open = useStoreState(store, 'open');
	const menuContent = useStoreState(store, 'contentElement');

	const [query, setQuery] = useSearchableMenuState(open);
	const [catalog, setCatalog] = useState<ComposerSkillCatalogItem[]>([]);
	const [loading, setLoading] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);

	const [view, setView] = useState<ComposerSkillCatalogItem>();
	const [preview, setPreview] = useState<ReviewInstruction>();
	const [argumentsRequest, setArgumentsRequest] = useState<ArgumentRequest>();
	const [values, setValues] = useState<Record<string, string>>({});

	const generation = useRef(0);
	const pending = useRef(false);
	const selectionRef = useRef(selected);

	useEffect(() => {
		selectionRef.current = selected;
	}, [selected]);

	useEffect(() => {
		if (disabled) {
			generation.current += 1;
			pending.current = false;
			store.hide();
			// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setBusy(false);
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setArgumentsRequest(undefined);
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setView(undefined);
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setPreview(undefined);
		}
	}, [disabled, store]);

	useEffect(() => {
		return () => {
			generation.current += 1;
		};
	}, []);

	const refresh = async (force = false) => {
		const current = ++generation.current;

		setLoading(true);
		setError('');

		try {
			const items = await skillAppAPI.listComposerSkillCatalog(force);

			if (generation.current !== current) {
				return;
			}

			setCatalog(
				items
					.filter(item => hasSkillTag(item, REVIEW_TEMPLATE_TAG))
					.toSorted((a, b) => getSkillDisplayName(a).localeCompare(getSkillDisplayName(b)))
			);

			setLoaded(true);
		} catch (cause) {
			if (generation.current === current) {
				setError(getErrorMessage(cause, 'Review instructions could not be loaded.'));
			}
		} finally {
			if (generation.current === current) {
				setLoading(false);
			}
		}
	};

	useEffect(() => {
		if (!open || disabled || loaded || loading || error) {
			return;
		}

		// oxlint-disable-next-line react/set-state-in-effect
		void refresh();
	}, [disabled, error, loaded, loading, open]);

	const selectedKeys = useMemo(() => new Set(selected.map(item => item.key)), [selected]);

	const available = useMemo(
		() =>
			rankSearchableItems(
				catalog.filter(item => !selectedKeys.has(artifactRefKey(item.ref))),
				{
					query,
					getKey: item => artifactRefKey(item.ref),
					getFields: item => [
						{ value: getSkillDisplayName(item), weight: 6 },
						{ value: item.name, weight: 4 },
						{ value: item.description, weight: 3 },
						{ value: item.tags, weight: 2 },
					],
				}
			),
		[catalog, query, selectedKeys]
	);

	const add = async (item: ComposerSkillCatalogItem, args?: Record<string, string>) => {
		if (disabled || pending.current || !skillCanRenderText(item) || !hasSkillTag(item, REVIEW_TEMPLATE_TAG)) {
			return;
		}

		const current = ++generation.current;

		pending.current = true;
		setBusy(true);
		setError('');

		try {
			const details = await skillAppAPI.getArtifactSkillDetails(item.ref, item.revision);

			if (generation.current !== current) {
				return;
			}

			const fields = details.document.arguments ?? [];

			if (fields.length > 0 && !args) {
				setValues(Object.fromEntries(fields.map(field => [field.name, field.default ?? ''])));

				setArgumentsRequest({ item, fields });
				store.hide();

				return;
			}

			const rendered = await renderSkillTextOnly(item, args ?? {}, REVIEW_TEMPLATE_TAG);

			if (generation.current !== current) {
				return;
			}

			const previous = selectionRef.current;

			const next = [...previous.filter(value => value.key !== rendered.key), rendered];

			if (next.length > 64) {
				throw new Error('Select no more than 64 review instructions.');
			}

			selectionRef.current = next;
			onChange(next);

			setArgumentsRequest(undefined);
		} catch (cause) {
			if (generation.current === current) {
				setError(getErrorMessage(cause, 'The instructions could not be prepared.'));
			}
		} finally {
			if (generation.current === current) {
				pending.current = false;
				setBusy(false);
			}
		}
	};

	return (
		<>
			<MenuButton
				store={store}
				ref={buttonRef}
				disabled={disabled}
				className={`${actionTriggerChipButtonClasses} shrink-0 ${
					selected.length > 0 ? 'border-secondary/50 bg-secondary/10' : ''
				}`}
				aria-label={`Review instructions: ${selected.length} selected`}
			>
				<ActionTriggerChipContent
					icon={<LuFileText size={14} />}
					label="Review instructions"
					count={selected.length > 0 || undefined}
					labelClassName="min-w-0 truncate text-xs font-normal"
					open={open}
				/>
			</MenuButton>

			<ActionTriggerMenu store={store} className="w-[min(34rem,94vw)]">
				<ActionTriggerMenuHeader>
					<SearchableMenuInput
						open={open}
						query={query}
						onQueryChange={setQuery}
						placeholder="Search review instructions..."
						onFocusFirstItem={() => {
							focusFirstSearchableMenuItem(menuContent);
						}}
						onEnterFirstResult={() => {
							const first = available.find(a => {
								return skillCanRenderText(a);
							});

							if (first) {
								void add(first);
							}
						}}
						onEscape={() => {
							store.hide();
						}}
					/>

					<div className={actionTriggerMenuHeaderRowClasses}>
						<span className="font-semibold">Review instructions</span>

						<div className="flex items-center gap-1">
							<Link
								to="/skills"
								className="btn btn-ghost btn-xs rounded-lg"
								onClick={() => {
									store.hide();
								}}
							>
								Manage
								<LuArrowRight size={12} />
							</Link>

							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								disabled={loading || busy}
								onClick={() => {
									void refresh(true);
								}}
							>
								<LuRefreshCw size={12} className={loading ? 'animate-spin' : undefined} />
								Refresh
							</button>
						</div>
					</div>

					<p className="text-base-content/60 text-xs">
						Skills tagged codereviewer are rendered as instructions. They do not activate Skill sessions or attach
						resources.
					</p>

					{error ? (
						<p role="alert" className="text-error text-xs">
							{error}
						</p>
					) : null}
				</ActionTriggerMenuHeader>

				<ActionTriggerMenuBody className="space-y-1">
					{loading ? <output className="text-base-content/60 p-2 text-xs">Loading instructions...</output> : null}

					{available.map(item => (
						<div
							key={artifactRefKey(item.ref)}
							className="border-base-content/10 flex items-center gap-1 rounded-xl border p-1"
						>
							<MenuItem
								store={store}
								hideOnClick={false}
								data-searchable-menu-item="true"
								className={`${actionTriggerMenuItemClasses} min-w-0 flex-1`}
								disabled={busy || disabled || !skillCanRenderText(item)}
								onClick={() => {
									void add(item);
								}}
							>
								<LuPlus size={14} />

								<div className="min-w-0 flex-1">
									<div className="truncate font-medium">{getSkillDisplayName(item)}</div>

									<p className="text-base-content/60 line-clamp-2 text-xs">{item.description}</p>

									<span className="text-base-content/50 text-[10px]">
										{getSkillSourceLabel(item)}
										{item.hasArguments ? ' · Arguments' : ''}
										{!skillCanRenderText(item) ? ' · Unavailable' : ''}
									</span>
								</div>
							</MenuItem>

							<button
								type="button"
								className="btn btn-ghost btn-xs btn-circle"
								aria-label={`View ${getSkillDisplayName(item)}`}
								onClick={() => {
									store.hide();
									setView(item);
								}}
							>
								<LuEye size={14} />
							</button>
						</div>
					))}

					{loaded && available.length === 0 ? (
						<p className="text-base-content/60 p-2 text-xs">
							{catalog.length > 0
								? 'No additional matching instructions.'
								: 'No Skills tagged codereviewer were found.'}
						</p>
					) : null}
				</ActionTriggerMenuBody>

				<ComposerDropdownSelectedPanel
					label="Selected instructions"
					isEmpty={selected.length === 0}
					summary={`${selected.length} selected`}
					help="The prepared instruction text is retained with this review."
					actions={
						selected.length > 0 ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs text-error"
								disabled={busy || disabled}
								onClick={() => {
									selectionRef.current = [];
									onChange([]);
								}}
							>
								Clear
							</button>
						) : undefined
					}
				>
					{selected.map(item => (
						<div key={item.key} className="bg-base-200 flex items-center gap-1 rounded-xl p-2">
							<LuCheck size={13} />

							<span className="min-w-0 flex-1 truncate">{item.label}</span>

							<span className="text-base-content/60 text-[10px]">v{item.revision}</span>

							<button
								type="button"
								className="btn btn-ghost btn-xs btn-circle"
								aria-label={`View rendered ${item.label}`}
								onClick={() => {
									store.hide();
									setPreview(item);
								}}
							>
								<LuEye size={13} />
							</button>

							<button
								type="button"
								className="btn btn-ghost btn-xs btn-circle text-error"
								disabled={busy || disabled}
								aria-label={`Remove ${item.label}`}
								onClick={() => {
									const next = selected.filter(value => value.key !== item.key);

									selectionRef.current = next;
									onChange(next);
								}}
							>
								<LuX size={13} />
							</button>
						</div>
					))}
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>

			<SkillDetailsModal
				isOpen={Boolean(view)}
				skill={view ? skillDetailsSubjectFromComposerSkill(view) : null}
				showPreview
				onClose={() => {
					setView(undefined);
				}}
			/>

			<InstructionSourceDetailsModal
				isOpen={Boolean(preview)}
				source={
					preview
						? {
								displayName: preview.label,
								sourceLabel: `Prepared review instructions · revision ${preview.revision}`,
								text: preview.text,
							}
						: null
				}
				onClose={() => {
					setPreview(undefined);
				}}
			/>

			{argumentsRequest ? (
				<ModalDialogLayout
					isOpen
					blockCancel
					isBusy={busy}
					onClose={() => {
						setArgumentsRequest(undefined);
					}}
				>
					<ModalPanelLayout width="compact">
						<ModalHeader
							title={getSkillDisplayName(argumentsRequest.item)}
							description="Prepare these review instructions."
							onClose={() => {
								setArgumentsRequest(undefined);
							}}
							closeDisabled={busy}
						/>

						<ModalBodyLayout>
							{argumentsRequest.fields.map(field => (
								<label key={field.name} className="block space-y-1">
									<span className="text-sm font-medium">{field.name}</span>

									{field.description ? (
										<span className="text-base-content/60 block text-xs">{field.description}</span>
									) : null}

									<input
										className="input w-full rounded-xl"
										value={values[field.name] ?? ''}
										disabled={busy}
										onChange={event => {
											const value = event.currentTarget.value;

											setValues(previous => ({
												...previous,
												[field.name]: value,
											}));
										}}
									/>
								</label>
							))}

							{error ? (
								<p role="alert" className="text-error text-xs">
									{error}
								</p>
							) : null}
						</ModalBodyLayout>

						<ModalActions>
							<button
								type="button"
								className="btn rounded-xl"
								disabled={busy}
								onClick={() => {
									setArgumentsRequest(undefined);
								}}
							>
								Cancel
							</button>

							<button
								type="button"
								className="btn btn-primary rounded-xl"
								disabled={busy}
								onClick={() => {
									void add(argumentsRequest.item, values);
								}}
							>
								{busy ? 'Preparing...' : 'Add instructions'}
							</button>
						</ModalActions>
					</ModalPanelLayout>
				</ModalDialogLayout>
			) : null}
		</>
	);
}
