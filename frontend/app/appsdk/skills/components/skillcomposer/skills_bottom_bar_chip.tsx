import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
	LuArrowRight,
	LuCheck,
	LuCircleAlert,
	LuEye,
	LuFilePlus,
	LuPlus,
	LuRefreshCw,
	LuX,
	LuZap,
} from 'react-icons/lu';

import type { MenuStore } from '@ariakit/react';
import { MenuButton, MenuItem, useStoreState } from '@ariakit/react';
import { Link } from 'react-router';

import { skillAppAPI } from '@/appsdk/app/spec/appapi';
import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
	actionTriggerMenuMetaClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';
import {
	searchableMenuEmptyStateClasses,
	SearchableMenuInput,
} from '@/appsdk/app/components/searchmenu/searchable_menu';
import {
	focusFirstSearchableMenuItem,
	isSearchQueryActive,
	rankSearchableItems,
	useSearchableMenuState,
} from '@/appsdk/app/components/searchmenu/searchable_menu_utils';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';
import { sourceHealthIsUnavailable, sourceHealthPresentation } from '@/appsdk/artifacts/lib/source_health';

import type { ComposerAgentSkillContext } from '@/appsdk/sessions/components/workflowcomposer/hooks/use_agent_skill_context';

import type { ComposerSkillCatalogItem } from '@/appsdk/skills/spec/skill_app_interface';
import { SkillInsert } from '@/appsdk/skills/spec/skill';
import type { SkillDetailsSubject } from '@/appsdk/skills/lib/skill_details_subject';
import {
	skillDetailsSubjectFromComposerSkill,
	skillDetailsSubjectFromReference,
} from '@/appsdk/skills/lib/skill_details_subject';
import { getSkillDisplayName, getSkillSecondaryLabel, getSkillSourceLabel } from '@/appsdk/skills/lib/skill_label';
import type { InstructionSourceDetails } from '@/appsdk/skills/components/instruction_source_details_modal';
import type { SystemPromptController } from '@/appsdk/skills/components/skillcomposer/hooks/use_system_prompt';
import type { SystemInstructionSource } from '@/appsdk/skills/components/skillcomposer/prompt_utils';
import { InstructionSourceDetailsModal } from '@/appsdk/skills/components/instruction_source_details_modal';
import { SkillDetailsModal } from '@/appsdk/skills/components/skill_details_modal';

function instructionSourceLabel(source: SystemInstructionSource): string {
	switch (source.sourceKind) {
		case 'session':
			return 'Conversation';

		case 'restored-conversation':
			return 'Previous conversation';

		default:
			return source.pluginDisplayName || 'Skill';
	}
}

function selectable(item: ComposerSkillCatalogItem): boolean {
	return (
		item.runtimeResolved &&
		item.enabled &&
		item.state === ArtifactState.Available &&
		!sourceHealthIsUnavailable(item.sourceHealth) &&
		item.insert === SkillInsert.Instructions
	);
}

function addSkillRef(refs: ArtifactRef[], ref: ArtifactRef): ArtifactRef[] {
	const key = artifactRefKey(ref);
	return [...refs.filter(value => artifactRefKey(value) !== key), ref];
}

function removeSkillRef(refs: ArtifactRef[], ref: ArtifactRef): ArtifactRef[] {
	const key = artifactRefKey(ref);
	return refs.filter(value => artifactRefKey(value) !== key);
}

interface SkillsBottomBarChipProps {
	store: MenuStore;
	shortcut: string;
	allSkills: ComposerSkillCatalogItem[];
	loading: boolean;
	loadError?: string | null;
	enabledSkillRefs: ArtifactRef[];
	activeSkillRefs: ArtifactRef[];
	setEnabledSkillRefs: Dispatch<SetStateAction<ArtifactRef[]>>;
	setActiveSkillRefs: Dispatch<SetStateAction<ArtifactRef[]>>;
	onEnableAll: () => void;
	onDisableAll: () => void;
	onRefreshSkills: () => Promise<void>;
	systemPrompt: SystemPromptController;
	agentSkills: ComposerAgentSkillContext[];
	agentSkillsLoading: boolean;
	agentSkillsError?: string;
	isInputLocked?: boolean;
	manageHref?: string;
}

function skillRef(item: ComposerSkillCatalogItem): ArtifactRef {
	return {
		rootID: item.ref.rootID,
		artifactID: item.ref.artifactID,
	};
}

function skillKey(item: ComposerSkillCatalogItem): string {
	return artifactRefKey(skillRef(item));
}

function skillLabel(item: ComposerSkillCatalogItem): string {
	return getSkillDisplayName(item);
}

function compareSkills(left: ComposerSkillCatalogItem, right: ComposerSkillCatalogItem): number {
	return (
		skillLabel(left).localeCompare(skillLabel(right), undefined, {
			numeric: true,
			sensitivity: 'base',
		}) || skillKey(left).localeCompare(skillKey(right))
	);
}

function canActivate(item: ComposerSkillCatalogItem): boolean {
	return !item.hasArguments;
}

export function SkillsBottomBarChip({
	store,
	shortcut,
	allSkills,
	loading,
	loadError,
	enabledSkillRefs,
	activeSkillRefs,
	setEnabledSkillRefs,
	setActiveSkillRefs,
	onEnableAll,
	onDisableAll,
	onRefreshSkills,
	systemPrompt,
	agentSkills,
	agentSkillsLoading,
	agentSkillsError,
	isInputLocked = false,
	manageHref,
}: SkillsBottomBarChipProps) {
	const open = useStoreState(store, 'open');
	const menuContentElement = useStoreState(store, 'contentElement');
	const [searchQuery, setSearchQuery] = useSearchableMenuState(open);
	const [actionError, setActionError] = useState('');
	const [viewedSkillSubject, setViewedSkillSubject] = useState<SkillDetailsSubject | null>(null);
	const [viewedInstructionSource, setViewedInstructionSource] = useState<InstructionSourceDetails | null>(null);

	const instructionVersionRef = useRef(0);
	useLayoutEffect(() => {
		instructionVersionRef.current += 1;
		return () => {
			instructionVersionRef.current += 1;
		};
	}, [isInputLocked]);

	useEffect(() => {
		if (isInputLocked) {
			store.hide();
		}
	}, [isInputLocked, store]);

	const instructionSkills = useMemo(
		() => allSkills.filter(skill => skill.insert !== SkillInsert.UserMessage).toSorted(compareSkills),
		[allSkills]
	);
	const selectableInstructionSkillCount = useMemo(
		() =>
			instructionSkills.filter(s => {
				return selectable(s);
			}).length,
		[instructionSkills]
	);

	const visibleSkills = useMemo(() => {
		if (!isSearchQueryActive(searchQuery)) {
			return instructionSkills;
		}

		return rankSearchableItems(instructionSkills, {
			query: searchQuery,
			getKey: skillKey,
			getFields: skill => [
				{ value: skillLabel(skill), weight: 7 },
				{ value: skill.name, weight: 6 },
				{ value: skill.description, weight: 3 },
				{ value: skill.runtimeError, weight: 1 },
				{ value: skill.location, weight: 2 },
				...(skill.tags ?? []).map(tag => ({ value: tag, weight: 2 })),
				...(skill.arguments ?? []).map(argument => ({ value: argument.name, weight: 1 })),
				...(skill.runtimeWarnings ?? []).map(warning => ({ value: warning, weight: 1 })),
			],
			fallbackCompare: compareSkills,
		});
	}, [instructionSkills, searchQuery]);

	const enabledKeys = useMemo(
		() =>
			new Set(
				enabledSkillRefs.map(r => {
					return artifactRefKey(r);
				})
			),
		[enabledSkillRefs]
	);
	const activeKeys = useMemo(
		() =>
			new Set(
				activeSkillRefs.map(r => {
					return artifactRefKey(r);
				})
			),
		[activeSkillRefs]
	);

	const selectedSourceKeys = useMemo(
		() => new Set(systemPrompt.selectedInstructionSourceKeys),
		[systemPrompt.selectedInstructionSourceKeys]
	);
	const selectedInstructionSources = useMemo(
		() => systemPrompt.instructionSources.filter(source => selectedSourceKeys.has(source.identityKey)),
		[selectedSourceKeys, systemPrompt.instructionSources]
	);
	const availableInstructionSources = useMemo(
		() => systemPrompt.instructionSources.filter(source => !selectedSourceKeys.has(source.identityKey)),
		[selectedSourceKeys, systemPrompt.instructionSources]
	);
	const hasAvailableModelDefault = Boolean(systemPrompt.modelDefaultPrompt.trim() && !systemPrompt.includeModelDefault);
	const hasAvailableInstructionSources = hasAvailableModelDefault || availableInstructionSources.length > 0;
	const selectedInstructionSkillKeys = useMemo(
		() =>
			new Set(selectedInstructionSources.flatMap(source => (source.skillRef ? [artifactRefKey(source.skillRef)] : []))),
		[selectedInstructionSources]
	);

	const availableSkills = useMemo(
		() =>
			visibleSkills.filter(
				skill => !enabledKeys.has(skillKey(skill)) && !selectedInstructionSkillKeys.has(skillKey(skill))
			),
		[enabledKeys, selectedInstructionSkillKeys, visibleSkills]
	);
	const instructionSkillByKey = useMemo(
		() => new Map(instructionSkills.map(skill => [skillKey(skill), skill] as const)),
		[instructionSkills]
	);
	const selectedSessionSkills = useMemo(
		() =>
			[...new Map([...enabledSkillRefs, ...activeSkillRefs].map(ref => [artifactRefKey(ref), ref])).values()].map(
				ref => ({
					ref,
					skill: instructionSkillByKey.get(artifactRefKey(ref)),
				})
			),
		[activeSkillRefs, enabledSkillRefs, instructionSkillByKey]
	);

	const openSkillDetails = (ref: ArtifactRef, fallbackLabel: string, sourceLabel: string) => {
		const knownSkill = instructionSkillByKey.get(artifactRefKey(ref));

		setViewedSkillSubject(null);
		setViewedSkillSubject(
			knownSkill
				? skillDetailsSubjectFromComposerSkill(knownSkill)
				: skillDetailsSubjectFromReference(ref, {
						displayName: fallbackLabel,
						enabled: false,
						runtimeResolved: false,
						sourceLabel,
					})
		);
		store.hide();
	};

	const openInstructionSourceDetails = (source: SystemInstructionSource) => {
		if (source.skillRef) {
			openSkillDetails(source.skillRef, source.displayName, instructionSourceLabel(source));
			return;
		}

		setViewedInstructionSource({
			displayName: source.displayName,
			sourceLabel: instructionSourceLabel(source),
			text: source.text,
		});
		store.hide();
	};

	const enabledCount = enabledKeys.size;
	const activeCount = activeKeys.size;

	const selectedSystemSourceCount =
		(systemPrompt.includeModelDefault && systemPrompt.modelDefaultPrompt.trim() ? 1 : 0) +
		selectedInstructionSources.length;
	const availableInstructionSourceCount = (hasAvailableModelDefault ? 1 : 0) + availableInstructionSources.length;
	const configuredCount = selectedSessionSkills.length + selectedSystemSourceCount + agentSkills.length;
	const skillHeaderMeta = isSearchQueryActive(searchQuery)
		? `${availableSkills.length} match${availableSkills.length === 1 ? '' : 'es'}`
		: `${selectableInstructionSkillCount} available · ${configuredCount} added`;
	const firstVisibleSkill =
		availableSkills.find(s => {
			return selectable(s);
		}) ?? null;

	const updateEnabled = (item: ComposerSkillCatalogItem, enabled: boolean) => {
		if (enabled && !selectable(item)) {
			return;
		}

		const ref = skillRef(item);

		setEnabledSkillRefs(previous => {
			if (enabled) {
				return addSkillRef(previous, ref);
			}
			return removeSkillRef(previous, ref);
		});

		if (!enabled) {
			setActiveSkillRefs(previous => removeSkillRef(previous, ref));
		}
	};

	const updateActive = (item: ComposerSkillCatalogItem, active: boolean) => {
		if (active && (!selectable(item) || item.hasArguments)) {
			return;
		}

		const ref = skillRef(item);

		if (active) {
			setEnabledSkillRefs(previous => addSkillRef(previous, ref));
			setActiveSkillRefs(previous => addSkillRef(previous, ref));
			return;
		}

		setActiveSkillRefs(previous => removeSkillRef(previous, ref));
	};

	const removeFromSkillSession = (item: ComposerSkillCatalogItem) => {
		const ref = skillRef(item);
		setEnabledSkillRefs(previous => removeSkillRef(previous, ref));
		setActiveSkillRefs(previous => removeSkillRef(previous, ref));
	};

	const addAsInstructions = async (item: ComposerSkillCatalogItem) => {
		if (isInputLocked) {
			return;
		}
		const version = instructionVersionRef.current;
		const ref = skillRef(item);
		const identity = `skill-instructions:${artifactRefKey(ref)}`;
		const existingSource = systemPrompt.instructionSources.find(source => source.identityKey === identity);

		if (existingSource) {
			removeFromSkillSession(item);
			if (!systemPrompt.selectedInstructionSourceKeys.includes(identity)) {
				systemPrompt.toggleInstructionSource(identity);
			}
			return;
		}

		try {
			const source = await skillAppAPI.prepareInstructionSource({
				ref: item.ref,
				name: item.name,
				displayName: item.displayName,
				description: item.description,
				state: item.state,
				enabled: item.enabled,
				revision: item.revision,
				definitionDigest: item.definitionDigest,
				builtIn: item.builtIn,
				managed: item.managed,
				sourceID: item.sourceID,
				sourceHealth: item.sourceHealth,
			});
			if (instructionVersionRef.current !== version) {
				return;
			}

			// This mode is deliberately text-only. Moving a Skill into the
			// system-instruction channel must remove it from Skill-session state.
			removeFromSkillSession(item);

			systemPrompt.addAndSelectInstructionSkillSource({
				displayName: skillLabel(item),
				prompt: source.text,
				skillRef: item.ref,
				sourceTags: source.tags,
			});
		} catch (cause) {
			if (instructionVersionRef.current === version) {
				setActionError(cause instanceof Error ? cause.message : 'Instructions could not be copied.');
			}
		}
	};

	const removeInstructionSource = (identityKey: string) => {
		systemPrompt.toggleInstructionSource(identityKey);
	};

	const chipTone =
		configuredCount > 0
			? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15'
			: open
				? 'border-base-300 bg-base-300/60'
				: 'border-transparent';

	const hoverTip = shortcut ? `Choose instruction Skills (${shortcut})` : 'Choose instruction Skills';

	const selectedSkillsPanel = (
		<>
			{agentSkillsLoading ? (
				<output className="text-base-content/60 block p-1 text-xs" aria-live="polite">
					Checking skills included by the selected agent…
				</output>
			) : null}

			{agentSkillsError ? (
				<div className="alert alert-warning rounded-xl text-xs">
					<LuCircleAlert size={14} />
					<span>{agentSkillsError}</span>
				</div>
			) : null}

			{agentSkills.length > 0 ? (
				<div className="border-secondary/30 bg-secondary/10 rounded-xl border p-2">
					<div className="mb-2 text-xs font-semibold">Included by selected agent</div>
					{agentSkills.map(agentSkill => (
						<div key={agentSkill.key} className="bg-base-100 mt-1 flex min-w-0 items-center gap-2 rounded-lg px-2 py-1">
							<LuZap size={13} className="shrink-0" />
							<div className="min-w-0 flex-1">
								<div className="truncate text-xs font-medium">{agentSkill.skillDisplayName}</div>
								<div className="text-base-content/60 truncate text-[10px]">{agentSkill.agentDisplayName}</div>
							</div>
							{agentSkill.available ? null : (
								<span className="badge badge-warning badge-xs" title={agentSkill.unavailableReason}>
									Unavailable
								</span>
							)}
							<button
								type="button"
								className="btn btn-ghost btn-xs btn-square shrink-0 rounded-lg"
								title={`View details for ${agentSkill.skillDisplayName}`}
								aria-label={`View details for ${agentSkill.skillDisplayName}`}
								onClick={() => {
									openSkillDetails(agentSkill.skill, agentSkill.skillDisplayName, agentSkill.agentDisplayName);
								}}
							>
								<LuEye size={13} />
							</button>
						</div>
					))}
				</div>
			) : null}

			{selectedSystemSourceCount > 0 ? (
				<div className="border-secondary/30 bg-secondary/10 rounded-xl border p-2">
					<div className="mb-2 text-xs font-semibold">System instruction sources</div>

					{systemPrompt.includeModelDefault && systemPrompt.modelDefaultPrompt.trim() ? (
						<div className="bg-base-100 flex items-center gap-2 rounded-lg px-2 py-1 text-xs">
							<span className="min-w-0 flex-1 truncate">Model default instructions</span>
							<button
								type="button"
								className="btn btn-ghost btn-xs btn-square shrink-0 rounded-lg"
								title="View model default instructions"
								aria-label="View model default instructions"
								onClick={() => {
									setViewedInstructionSource({
										displayName: 'Model default instructions',
										sourceLabel: 'Model',
										text: systemPrompt.modelDefaultPrompt,
									});
									store.hide();
								}}
							>
								<LuEye size={13} />
							</button>
							<button
								type="button"
								className="btn btn-ghost btn-xs text-error rounded-lg"
								disabled={isInputLocked}
								onClick={() => {
									systemPrompt.setIncludeModelDefault(false);
								}}
							>
								Remove
							</button>
						</div>
					) : null}

					{selectedInstructionSources.map(source => (
						<div
							key={source.identityKey}
							className="bg-base-100 mt-1 flex min-w-0 items-center gap-2 rounded-lg px-2 py-1"
						>
							<span className="min-w-0 flex-1 truncate text-xs">{source.displayName}</span>
							{source.sourceKind === 'session' ? (
								<span className="badge badge-primary badge-xs">Conversation</span>
							) : null}
							<button
								type="button"
								className="btn btn-ghost btn-xs btn-square shrink-0 rounded-lg"
								title={`View ${source.displayName}`}
								aria-label={`View ${source.displayName}`}
								onClick={() => {
									openInstructionSourceDetails(source);
								}}
							>
								<LuEye size={13} />
							</button>
							<button
								type="button"
								className="btn btn-ghost btn-xs text-error rounded-lg"
								disabled={isInputLocked}
								onClick={() => {
									removeInstructionSource(source.identityKey);
								}}
							>
								Remove
							</button>
						</div>
					))}
				</div>
			) : null}

			{selectedSessionSkills.length > 0 ? (
				<div className="border-base-300 bg-base-100 rounded-xl border p-2">
					<div className="mb-2 text-xs font-semibold">Selected Skills</div>

					{selectedSessionSkills.map(({ ref, skill }) => {
						const key = artifactRefKey(ref);
						const active = activeKeys.has(key);
						const label = skill ? skillLabel(skill) : 'Unavailable saved Skill';
						const secondaryName = skill ? getSkillSecondaryLabel(skill) : undefined;
						const sourceLabel = skill ? getSkillSourceLabel(skill) : undefined;
						const canMoveToInstructions = skill && selectable(skill) && !skill.hasArguments && !skill.hasResources;

						return (
							<div key={key} className="bg-base-200 mt-1 flex min-w-0 flex-wrap items-center gap-2 rounded-lg p-2">
								<LuZap size={13} className="shrink-0" />
								<div className="min-w-0 flex-1">
									<div className="truncate text-xs font-medium">{label}</div>
									{secondaryName ? (
										<div className="text-base-content/60 truncate text-[10px]">{secondaryName}</div>
									) : null}
								</div>
								<span className="badge badge-primary badge-xs">
									{enabledKeys.has(key) ? 'Session selection' : 'Inherited activation'}
								</span>
								{sourceLabel ? (
									<span className="badge badge-ghost badge-xs max-w-28 shrink-0 truncate" title={sourceLabel}>
										{sourceLabel}
									</span>
								) : null}
								{active ? <span className="badge badge-success badge-xs">Active</span> : null}
								{!skill ? <span className="badge badge-warning badge-xs">Unavailable</span> : null}
								<button
									type="button"
									className="btn btn-ghost btn-xs btn-square shrink-0 rounded-lg"
									title="View Skill details"
									aria-label={`View details for ${label}`}
									onClick={() => {
										openSkillDetails(ref, label, sourceLabel ?? 'Saved selection');
									}}
								>
									<LuEye size={13} />
								</button>
								{skill ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										disabled={isInputLocked || (!active && !canActivate(skill))}
										onClick={() => {
											updateActive(skill, !active);
										}}
									>
										{active ? 'Deactivate' : 'Activate'}
									</button>
								) : null}
								{canMoveToInstructions && skill ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										disabled={isInputLocked}
										onClick={() => {
											void addAsInstructions(skill);
										}}
									>
										Use only as instructions
									</button>
								) : null}
								<button
									type="button"
									className="btn btn-ghost btn-xs btn-square text-error shrink-0 rounded-lg"
									disabled={isInputLocked}
									title="Remove Skill"
									aria-label={`Remove ${label}`}
									onClick={() => {
										setEnabledSkillRefs(previous => removeSkillRef(previous, ref));
										setActiveSkillRefs(previous => removeSkillRef(previous, ref));
									}}
								>
									<LuX size={13} />
								</button>
							</div>
						);
					})}
				</div>
			) : null}
		</>
	);

	return (
		<>
			<div className="relative shrink-0" data-bottom-bar-skills>
				<HoverTip content={hoverTip} placement="top" wrapperElement="div" wrapperClassName="inline-flex max-w-full">
					<MenuButton
						store={store}
						className={`${actionTriggerChipButtonClasses} ${chipTone} ${isInputLocked ? 'opacity-60' : ''}`}
						aria-label={shortcut ? `Choose instruction Skills (${shortcut})` : 'Choose instruction Skills'}
						disabled={isInputLocked}
					>
						<ActionTriggerChipContent
							icon={<LuFilePlus size={14} />}
							label="Skills"
							suffix={configuredCount > 0 ? <LuCheck size={14} aria-hidden="true" /> : undefined}
							open={open}
						/>
					</MenuButton>
				</HoverTip>

				<ActionTriggerMenu store={store}>
					<ActionTriggerMenuHeader>
						<SearchableMenuInput
							open={open}
							query={searchQuery}
							onQueryChange={setSearchQuery}
							placeholder="Search instruction Skills…"
							disabled={loading || instructionSkills.length === 0}
							onFocusFirstItem={() => {
								focusFirstSearchableMenuItem(menuContentElement);
							}}
							onEnterFirstResult={() => {
								if (firstVisibleSkill && !isInputLocked && selectable(firstVisibleSkill)) {
									updateEnabled(firstVisibleSkill, !enabledKeys.has(skillKey(firstVisibleSkill)));
								}
							}}
							onEscape={() => {
								store.hide();
							}}
						/>

						<div className={actionTriggerMenuHeaderRowClasses}>
							<div className="min-w-0 flex-1 truncate text-xs font-semibold">Instruction Skills</div>
							<div className="flex shrink-0 items-center gap-2">
								<span className={actionTriggerMenuMetaClasses}>{skillHeaderMeta}</span>
								<div className="flex items-center gap-1">
									{manageHref ? (
										<Link
											to={manageHref}
											className="btn btn-ghost btn-xs rounded-lg"
											onClick={() => {
												store.hide();
											}}
										>
											Create/Manage
											<LuArrowRight size={12} />
										</Link>
									) : null}
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										disabled={isInputLocked || loading}
										onClick={() => {
											void onRefreshSkills();
										}}
										title="Refresh Skill catalog"
									>
										<LuRefreshCw size={12} className={loading ? 'animate-spin' : undefined} />
										<span className="ml-1">Refresh</span>
									</button>
								</div>
							</div>
						</div>

						{loadError ? (
							<div className="alert alert-warning rounded-xl text-xs">
								<LuCircleAlert size={14} />
								<span>{loadError}</span>
							</div>
						) : null}

						{actionError ? (
							<div className="alert alert-warning rounded-xl text-xs">
								<LuCircleAlert size={14} />
								<span>{actionError}</span>
							</div>
						) : null}
					</ActionTriggerMenuHeader>

					<ActionTriggerMenuBody className="space-y-2">
						<div className="border-base-300 bg-base-100 rounded-xl border p-2">
							<div className="mb-2 flex items-center justify-between gap-2">
								<div className="text-xs font-semibold">Available system instruction sources</div>
								<span className="text-base-content/60 text-[11px]">{availableInstructionSourceCount} available</span>
							</div>

							{hasAvailableModelDefault ? (
								<button
									type="button"
									className="hover:bg-base-200 flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left"
									disabled={isInputLocked}
									onClick={() => {
										systemPrompt.setIncludeModelDefault(true);
									}}
								>
									<span className="text-xs">Use model default instructions</span>
									<LuPlus size={12} />
								</button>
							) : null}

							{availableInstructionSources.map(source => (
								<button
									key={source.identityKey}
									type="button"
									className="hover:bg-base-200 flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left"
									disabled={isInputLocked}
									onClick={() => {
										systemPrompt.toggleInstructionSource(source.identityKey);
									}}
								>
									<span className="min-w-0 text-xs">
										<span className="flex min-w-0 items-center gap-1">
											<span className="truncate">{source.displayName}</span>
										</span>
										{source.sourceTags?.length ? (
											<span className="text-base-content/60 block text-[10px]">{source.sourceTags.join(', ')}</span>
										) : null}
									</span>
									<LuPlus size={12} className="shrink-0" />
								</button>
							))}

							{!hasAvailableInstructionSources ? (
								<div className="text-base-content/60 px-2 py-1 text-xs">
									All available instruction sources are already added below.
								</div>
							) : null}
						</div>

						<div className="flex justify-end px-1">
							<div className="flex gap-1">
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									disabled={isInputLocked || selectableInstructionSkillCount === 0}
									onClick={onEnableAll}
								>
									Enable all
								</button>
							</div>
						</div>

						{loading ? (
							<div className={`${actionTriggerMenuItemClasses} text-base-content/60 cursor-default`}>
								Loading Skills…
							</div>
						) : instructionSkills.length === 0 ? (
							<div className={`${actionTriggerMenuItemClasses} text-base-content/60 cursor-default`}>
								No runtime-resolved instruction Skills are available.
							</div>
						) : visibleSkills.length === 0 ? (
							<div className={searchableMenuEmptyStateClasses}>No Skills match your search.</div>
						) : availableSkills.length === 0 ? (
							<div className={searchableMenuEmptyStateClasses}>
								{isSearchQueryActive(searchQuery)
									? 'All matching instruction Skills are already added below.'
									: 'All available instruction Skills are already added below.'}
							</div>
						) : (
							<div className="space-y-1">
								{availableSkills.map(skill => {
									const key = skillKey(skill);
									const enabled = enabledKeys.has(key);
									const healthPresentation = sourceHealthPresentation(skill.sourceHealth);
									const active = activeKeys.has(key);
									const activationAllowed = canActivate(skill);
									const secondaryName = getSkillSecondaryLabel(skill);
									const sourceLabel = getSkillSourceLabel(skill);

									return (
										<MenuItem
											key={key}
											store={store}
											hideOnClick={false}
											disabled={isInputLocked}
											data-searchable-menu-item="true"
											className={`data-active-item:bg-base-200 flex flex-col items-start rounded-xl border p-2 ${
												enabled ? 'border-secondary/50 bg-secondary/10' : 'border-base-300'
											}`}
											onClick={event => {
												if (
													event.target instanceof Element &&
													event.target.closest('[data-skill-row-actions="true"]')
												) {
													return;
												}
												if (!selectable(skill) && !enabled) {
													return;
												}
												updateEnabled(skill, !enabled);
											}}
										>
											<div className="flex w-full items-start gap-2">
												<LuZap size={14} className="mt-0.5 shrink-0" />
												<div className="min-w-0 flex-1">
													<div className="truncate text-xs font-medium">{skillLabel(skill)}</div>
													{secondaryName ? (
														<div className="text-base-content/60 truncate text-[10px]">{secondaryName}</div>
													) : null}
													{skill.description ? (
														<div className="text-base-content/70 mt-1 line-clamp-2 text-xs">{skill.description}</div>
													) : null}
												</div>
												<span className="badge badge-ghost badge-xs max-w-28 shrink-0 truncate" title={sourceLabel}>
													{sourceLabel}
												</span>
												{enabled ? <LuCheck size={14} className="text-secondary shrink-0" /> : null}
											</div>
											<div className="mt-2 ml-6 flex flex-wrap items-center gap-1">
												{skill.hasArguments ? <span className="badge badge-warning badge-xs">Arguments</span> : null}
												{skill.hasResources ? <span className="badge badge-info badge-xs">Resources</span> : null}
												{skill.builtIn ? <span className="badge badge-ghost badge-xs">Built-in</span> : null}
												{active ? <span className="badge badge-success badge-xs">Active</span> : null}
												{healthPresentation.tone !== 'none' ? (
													<span className="badge badge-warning badge-xs" title={healthPresentation.label}>
														{healthPresentation.label}
													</span>
												) : null}
												{!selectable(skill) ? (
													<span
														className="badge badge-warning badge-xs"
														title={skill.runtimeError || skill.metadataError || healthPresentation.label}
													>
														Unavailable
													</span>
												) : null}
											</div>
											<div
												data-skill-row-actions="true"
												className="mt-2 ml-6 flex w-[calc(100%-1.5rem)] flex-wrap justify-end gap-1"
											>
												<button
													type="button"
													className="btn btn-ghost btn-xs btn-square rounded-lg"
													title="View Skill details"
													aria-label={`View details for ${skillLabel(skill)}`}
													onClick={() => {
														store.hide();
														setViewedSkillSubject(skillDetailsSubjectFromComposerSkill(skill));
													}}
												>
													<LuEye size={13} />
												</button>
												{enabled ? (
													<>
														<button
															type="button"
															className="btn btn-ghost btn-xs rounded-lg"
															disabled={isInputLocked || (!active && (!activationAllowed || !selectable(skill)))}
															title={
																activationAllowed
																	? active
																		? 'Deactivate this Skill for the next Run.'
																		: 'Activate this Skill for the next Run.'
																	: 'Argument-backed Skills can be enabled but cannot be preloaded as active.'
															}
															onClick={() => {
																updateActive(skill, !active);
															}}
														>
															{active ? 'Deactivate' : 'Activate'}
														</button>
														<button
															type="button"
															className="btn btn-ghost btn-xs text-error rounded-lg"
															disabled={isInputLocked}
															onClick={() => {
																updateEnabled(skill, false);
															}}
														>
															Disable
														</button>
													</>
												) : (
													<>
														<button
															type="button"
															className="btn btn-ghost btn-xs rounded-lg"
															disabled={isInputLocked || !selectable(skill)}
															onClick={() => {
																updateEnabled(skill, true);
															}}
														>
															Enable
														</button>
														<button
															type="button"
															className="btn btn-ghost btn-xs rounded-lg"
															disabled={isInputLocked || !selectable(skill) || !activationAllowed}
															onClick={() => {
																updateActive(skill, true);
															}}
														>
															Enable + activate
														</button>
													</>
												)}
												<button
													type="button"
													className="btn btn-ghost btn-xs rounded-lg"
													disabled={isInputLocked || !selectable(skill) || skill.hasArguments || skill.hasResources}
													title="Render this simple Skill as an explicit instruction source. This does not enable its lifecycle."
													onClick={() => {
														void addAsInstructions(skill);
													}}
												>
													{systemPrompt.selectedInstructionSourceKeys.includes(
														`skill-instructions:${artifactRefKey(skill.ref)}`
													)
														? 'Remove from instructions'
														: 'Add as instructions'}
												</button>
											</div>
										</MenuItem>
									);
								})}
							</div>
						)}
					</ActionTriggerMenuBody>

					<ComposerDropdownSelectedPanel
						label="Added Skills and instructions"
						ariaLabel="Added Skills and instructions"
						isEmpty={configuredCount === 0}
						emptyLabel="Choose a system instruction source or enable a Skill above to add it."
						help="Enabled Skills and selected instructions are used for the next response. Active controls preload behavior and is not an extra attachment."
						summary={
							configuredCount > 0 ? (
								<span>
									{configuredCount} added{activeCount > 0 ? ` · ${activeCount} active` : ''}
								</span>
							) : undefined
						}
						actions={
							configuredCount > 0 ? (
								<>
									{enabledCount > 0 ? (
										<button
											type="button"
											className="btn btn-ghost btn-xs text-error rounded-lg"
											disabled={isInputLocked}
											onClick={onDisableAll}
										>
											Clear selected Skills
										</button>
									) : null}
									<button
										type="button"
										className="btn btn-ghost btn-xs text-error rounded-lg"
										disabled={isInputLocked}
										onClick={() => {
											onDisableAll();
											systemPrompt.clearSessionInstructionSources();
										}}
									>
										Clear selected Skills and instructions
									</button>
								</>
							) : undefined
						}
					>
						{selectedSkillsPanel}
					</ComposerDropdownSelectedPanel>
				</ActionTriggerMenu>
			</div>

			<SkillDetailsModal
				isOpen={viewedSkillSubject !== null}
				skill={viewedSkillSubject}
				onClose={() => {
					setViewedSkillSubject(null);
				}}
			/>

			<InstructionSourceDetailsModal
				isOpen={viewedInstructionSource !== null}
				source={viewedInstructionSource}
				onClose={() => {
					setViewedInstructionSource(null);
				}}
			/>
		</>
	);
}
