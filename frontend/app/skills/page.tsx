import type { SubmitEventHandler } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { LuFolder, LuFolderPlus, LuPlus, LuRefreshCw, LuSearch } from 'react-icons/lu';

import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { throwIfAborted } from '@/appsdk/app/lib/async_utils';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { usePendingActions } from '@/appsdk/app/hooks/use_pending_actions';
import type { DropdownItem } from '@/appsdk/app/components/patterns/dropdown';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalField } from '@/appsdk/app/components/modal/modal_field';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { ActionDeniedAlertModal } from '@/appsdk/app/components/patterns/action_denied_modal';
import { DeleteConfirmationModal } from '@/appsdk/app/components/patterns/delete_confirmation_modal';
import { Dropdown } from '@/appsdk/app/components/patterns/dropdown';
import { Loader } from '@/appsdk/app/components/patterns/loader';
import { PageFrame } from '@/appsdk/app/components/patterns/page_frame';
import { ResourceError } from '@/appsdk/app/components/patterns/resource_error';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { PluginListItem } from '@/appsdk/artifacts/spec/plugin';
import { pluginListItemFromPluginView } from '@/appsdk/artifacts/spec/plugin';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';
import { sourceHealthIsUnavailable, sourceHealthPresentation } from '@/appsdk/artifacts/lib/source_health';
import { SourceHealthNotice } from '@/appsdk/artifacts/components/source_health_notice';

import type { StoreSkillListItem } from '@/appsdk/skills/spec/skill';
import { SkillInsert } from '@/appsdk/skills/spec/skill';
import { skillDetailsSubjectFromStoreSkill } from '@/appsdk/skills/lib/skill_details_subject';
import { SkillDetailsModal } from '@/appsdk/skills/components/skill_details_modal';

import { skillManagementAPI } from '@/managementsdk/app/spec/managementapi';
import { skillManagementPageAPI } from '@/managementsdk/app/spec/managementpageapi';
import { ManagementPageContent } from '@/managementsdk/app/components/page/page_content';
import { ManagementPageHeader } from '@/managementsdk/app/components/page/page_header';

import { ManagementPluginCreateModal } from '@/managementsdk/artifacts/components/plugin_create_modal';

import type { SkillManagementPresentation } from '@/managementsdk/skills/spec/skill_management_page_interface';

import type { SkillManagementFilter } from '@/skills/skill_management_utils';
import { SkillManagementInsertFilter, skillMatchesManagementFilter } from '@/skills/skill_management_utils';
import { SkillPluginCard } from '@/skills/skill_plugin_card';
import { canWriteSkillPlugin } from '@/skills/skill_utils';

interface PluginRow {
	plugin: PluginListItem;
	skills: StoreSkillListItem[];
	skillsLoaded: boolean;
	skillsLoading: boolean;
	skillsError?: string;
}

interface PageData {
	plugins: PluginRow[];
	allSkills: StoreSkillListItem[];
	presentations: Record<string, SkillManagementPresentation>;
}

interface SkillSourceGroup {
	key: string;
	rootID: string;
	sourceID: string;
	health: StoreSkillListItem['sourceHealth'];
	skills: StoreSkillListItem[];
}

function groupSkillsBySource(skills: StoreSkillListItem[]): SkillSourceGroup[] {
	const groups = new Map<string, SkillSourceGroup>();

	for (const skill of skills) {
		const key = `${skill.ref.rootID}:${skill.sourceID}`;
		const group = groups.get(key) ?? {
			key,
			rootID: skill.ref.rootID,
			sourceID: skill.sourceID,
			health: skill.sourceHealth,
			skills: [],
		};
		group.skills.push(skill);
		groups.set(key, group);
	}

	return [...groups.values()].toSorted((left, right) => left.key.localeCompare(right.key));
}

const skillInsertDropdownKeys = [
	SkillManagementInsertFilter.All,
	SkillInsert.Instructions,
	SkillInsert.UserMessage,
] as const;

const skillInsertDropdownItems: Record<SkillManagementFilter['insert'], DropdownItem> = {
	[SkillManagementInsertFilter.All]: { isEnabled: true },
	[SkillInsert.Instructions]: { isEnabled: true },
	[SkillInsert.UserMessage]: { isEnabled: true },
};

const skillInsertDropdownLabels: Record<SkillManagementFilter['insert'], string> = {
	[SkillManagementInsertFilter.All]: 'All Skills',
	[SkillInsert.Instructions]: 'Instruction Skills',
	[SkillInsert.UserMessage]: 'User-message templates',
};

function pluginKey(plugin: PluginListItem): string {
	return `${plugin.ref.rootID}:${plugin.ref.artifactID}`;
}

async function loadPageData(signal: AbortSignal, loadedPlugins: ReadonlySet<string>): Promise<PageData> {
	const data = await skillManagementPageAPI.loadManagementPageData();
	throwIfAborted(signal);

	return {
		plugins: await Promise.all(
			data.plugins.map(async plugin => {
				if (!loadedPlugins.has(pluginKey(plugin))) {
					return { plugin, skills: [], skillsLoaded: false, skillsLoading: false };
				}
				try {
					const result = await skillManagementPageAPI.getSkillPluginSkills(plugin, data.skills);
					throwIfAborted(signal);
					return {
						plugin: pluginListItemFromPluginView(result.plugin, plugin.builtIn),
						skills: result.skills,
						skillsLoaded: true,
						skillsLoading: false,
						skillsError: result.diagnostics.length > 0 ? result.diagnostics.join('\n') : undefined,
					};
				} catch (cause) {
					throwIfAborted(signal);
					return {
						plugin,
						skills: [],
						skillsLoaded: false,
						skillsLoading: false,
						skillsError: getErrorMessage(cause, 'Plugin membership could not be loaded.'),
					};
				}
			})
		),
		allSkills: data.skills,
		presentations: data.presentations,
	};
}

function SkillDirectoryRegistrationModal({
	isOpen,
	roots,
	plugins,
	onClose,
	onRegistered,
	onWarning,
}: {
	isOpen: boolean;
	roots: Array<{ rootID: string; label: string }>;
	plugins: PluginListItem[];
	onClose: () => void;
	onRegistered: () => Promise<void>;
	onWarning: (message: string) => void;
}) {
	const [path, setPath] = useState('');
	const [sourceDisplayName, setSourceDisplayName] = useState('');
	const [error, setError] = useState('');
	const [saving, setSaving] = useState(false);
	const [destinationKey, setDestinationKey] = useState('');
	const destinations = plugins.filter(p => {
		return canWriteSkillPlugin(p);
	});
	const destination = destinations.find(plugin => pluginKey(plugin) === destinationKey);
	const destinationValue = destination ? destinationKey : '';
	const destinationDropdownItems = useMemo(
		() =>
			Object.fromEntries(destinations.map(plugin => [pluginKey(plugin), { isEnabled: true }])) as Record<
				string,
				DropdownItem
			>,
		[destinations]
	);
	const destinationLabel = (key: string) => {
		const plugin = destinations.find(candidate => pluginKey(candidate) === key);
		if (!plugin) {
			return 'Select a Skill Plugin';
		}

		const pluginLabel = plugin.displayName || plugin.name;
		const rootLabel = roots.find(root => root.rootID === plugin.ref.rootID)?.label;

		return rootLabel && rootLabel !== pluginLabel ? `${rootLabel} / ${pluginLabel}` : pluginLabel;
	};

	if (!isOpen) {
		return null;
	}

	const chooseDirectory = async () => {
		try {
			const selected = await hostAppAPI.pickDirectoryPath();
			if (selected) {
				setPath(selected);
			}
		} catch (cause) {
			setError(getErrorMessage(cause, 'Directory chooser could not be opened.'));
		}
	};

	const submit: SubmitEventHandler<HTMLFormElement> = async event => {
		event.preventDefault();
		event.stopPropagation();

		if (!path.trim() || !sourceDisplayName.trim() || !destination) {
			setError('Directory, source display name, and destination Plugin are required.');
			return;
		}

		setSaving(true);
		setError('');

		try {
			const result = await skillManagementAPI.registerSkillDirectoryAndAttach(
				{
					rootID: destination.ref.rootID,
					rootPath: path.trim(),
					sourceDisplayName: sourceDisplayName.trim(),
				},
				destination
			);

			onClose();

			const warnings = [...result.warnings];
			try {
				await onRegistered();
			} catch (cause) {
				warnings.push(
					`Directory registered, but the page could not be reloaded: ${getErrorMessage(cause, 'unknown error')}`
				);
			}

			if (warnings.length > 0) {
				onWarning(warnings.join('\n'));
			}
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'Skill directory could not be registered.');
		} finally {
			setSaving(false);
		}
	};

	return (
		<ModalDialogLayout isOpen onClose={onClose} blockCancel>
			<ModalPanelLayout>
				<ModalHeader
					title="Import Skills"
					description="Choose the source directory and the Skill Plugin that will receive the discovered Skills."
					onClose={onClose}
					closeDisabled={saving}
				/>
				<form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
					<ModalBodyLayout>
						{error ? <div className="alert alert-error rounded-2xl text-sm">{error}</div> : null}
						<ModalField label="Destination Plugin" required>
							<Dropdown<string>
								dropdownItems={destinationDropdownItems}
								orderedKeys={destinations.map(plugin => {
									return pluginKey(plugin);
								})}
								selectedKey={destinationValue}
								onChange={value => {
									setDestinationKey(value);
								}}
								filterDisabled={false}
								title="Select Destination Plugin"
								placeholderLabel="Select a Skill Plugin"
								getDisplayName={destinationLabel}
								disabled={saving || destinations.length === 0}
								inlineMenu
								maxMenuHeight={240}
							/>
						</ModalField>

						<ModalField label="Directory" htmlFor="skill-directory-path" required>
							<div className="flex gap-2">
								<input
									id="skill-directory-path"
									className="input min-w-0 flex-1 rounded-xl font-mono text-xs"
									value={path}
									disabled={saving}
									onChange={event => {
										setPath(event.currentTarget.value);
									}}
									placeholder="/path/to/skills"
								/>
								<button type="button" className="btn btn-ghost rounded-xl" disabled={saving} onClick={chooseDirectory}>
									<LuFolder />
									Choose
								</button>
							</div>
						</ModalField>

						<ModalField label="Source display name" htmlFor="skill-directory-source-name" required>
							<input
								id="skill-directory-source-name"
								className="input w-full rounded-xl"
								value={sourceDisplayName}
								disabled={saving}
								onChange={event => {
									setSourceDisplayName(event.currentTarget.value);
								}}
								placeholder="Repository Skills"
							/>
						</ModalField>

						<div className="alert alert-info rounded-2xl text-sm">
							Every discovered Skill from this Source is attached to the selected Plugin.
						</div>
					</ModalBodyLayout>

					<ModalActions>
						<button type="button" className="btn bg-base-300 rounded-xl" disabled={saving} onClick={onClose}>
							Cancel
						</button>
						<button type="submit" className="btn btn-primary rounded-xl" disabled={saving}>
							{saving ? 'Importing...' : 'Import Skills'}
						</button>
					</ModalActions>
				</form>
			</ModalPanelLayout>
		</ModalDialogLayout>
	);
}

// oxlint-disable-next-line no-restricted-exports
export default function SkillsPage() {
	const loadedPluginsRef = useRef(new Set<string>());
	const loadGenerationRef = useRef(0);
	const pluginRequestsRef = useRef(new Map<string, number>());
	const load = useCallback(async (signal: AbortSignal) => loadPageData(signal, new Set(loadedPluginsRef.current)), []);
	const { data, error, isLoading, isRefreshing, hasResolved, reloadOrThrow, setData } = useAsyncResource(load, {
		initialData: {
			plugins: [],
			allSkills: [],
			presentations: {},
		} satisfies PageData,
	});

	const [isCreatePluginOpen, setIsCreatePluginOpen] = useState(false);
	const [isDirectoryRegistrationOpen, setIsDirectoryRegistrationOpen] = useState(false);
	const [alert, setAlert] = useState('');
	const [filter, setFilter] = useState<SkillManagementFilter>({
		query: '',
		insert: SkillManagementInsertFilter.All,
		tags: [],
	});
	const [skillToView, setSkillToView] = useState<StoreSkillListItem | null>(null);
	const [skillToPurge, setSkillToPurge] = useState<StoreSkillListItem | null>(null);
	const [purging, setPurging] = useState(false);
	const { isPending, runAction } = usePendingActions();

	const refresh = useCallback(async () => {
		loadGenerationRef.current += 1;
		await skillManagementPageAPI.refreshSkillCatalog();
		await reloadOrThrow();
	}, [reloadOrThrow]);

	const reloadAfterMutation = useCallback(
		async (message: string) => {
			try {
				await refresh();
			} catch (cause) {
				setAlert(
					`${message} succeeded, but the page could not be refreshed: ${getErrorMessage(cause, 'unknown error')}`
				);
			}
		},
		[refresh]
	);

	const refreshSources = useCallback(async () => {
		let sourceRefreshError: unknown;

		try {
			await skillManagementAPI.refreshAllSkillSources();
		} catch (cause) {
			sourceRefreshError = cause;
		}

		try {
			await refresh();
		} catch (cause: unknown) {
			if (sourceRefreshError) {
				throw new Error(
					`${getErrorMessage(sourceRefreshError, 'Skill sources could not be refreshed.')}\n${getErrorMessage(
						cause,
						'Skill management data could not be reloaded.'
					)}`,
					{ cause: cause }
				);
			}
			throw cause;
		}

		if (sourceRefreshError) {
			throw sourceRefreshError instanceof Error
				? sourceRefreshError
				: new Error(getErrorMessage(sourceRefreshError, 'Skill sources could not be refreshed.'));
		}
	}, [refresh]);

	const refreshSkillSource = useCallback(
		async (rootID: string, sourceID: string) => {
			await skillManagementAPI.refreshSkillSource(rootID, sourceID);
			await refresh();
		},
		[refresh]
	);

	const handleRefreshSources = () => {
		refreshSources().catch((cause: unknown) => {
			setAlert(getErrorMessage(cause, 'Skill management data could not be refreshed.'));
		});
	};

	const handleUnattachedSkillToggle = (skill: StoreSkillListItem) => {
		runAction(`orphan:${artifactRefKey(skill.ref)}:toggle`, () => toggleSkill(skill, !skill.enabled)).catch(
			(cause: unknown) => {
				setAlert(getErrorMessage(cause, 'Skill enablement could not be changed.'));
			}
		);
	};

	const roots = useMemo(
		() =>
			[
				...new Map(
					data.plugins
						.filter(row => row.plugin.baseline && !row.plugin.builtIn)
						.map(row => [row.plugin.ref.rootID, row.plugin.displayName || row.plugin.name] as const)
				).entries(),
			].map(([rootID, label]) => ({
				rootID,
				label,
			})),
		[data.plugins]
	);

	const defaultCreationRootID = roots[0]?.rootID ?? '';
	const updatePluginRow = useCallback(
		(plugin: PluginListItem, update: (row: PluginRow) => PluginRow) => {
			setData(previous => ({
				...previous,
				plugins: previous.plugins.map(row => (pluginKey(row.plugin) === pluginKey(plugin) ? update(row) : row)),
			}));
		},
		[setData]
	);

	const loadPluginSkills = useCallback(
		async (plugin: PluginListItem) => {
			const key = pluginKey(plugin);
			loadedPluginsRef.current.add(key);
			const generation = loadGenerationRef.current;
			const request = (pluginRequestsRef.current.get(key) ?? 0) + 1;
			pluginRequestsRef.current.set(key, request);
			updatePluginRow(plugin, row => ({
				...row,
				skillsLoading: true,
				skillsError: undefined,
			}));

			try {
				const result = await skillManagementPageAPI.getSkillPluginSkills(plugin);
				if (generation !== loadGenerationRef.current || pluginRequestsRef.current.get(key) !== request) {
					return;
				}
				updatePluginRow(plugin, row => ({
					...row,
					plugin: pluginListItemFromPluginView(result.plugin, row.plugin.builtIn),
					skills: result.skills,
					skillsLoaded: true,
					skillsLoading: false,
					skillsError: result.diagnostics.length > 0 ? result.diagnostics.join('\n') : undefined,
				}));
			} catch (getError) {
				if (generation !== loadGenerationRef.current || pluginRequestsRef.current.get(key) !== request) {
					return;
				}
				updatePluginRow(plugin, row => ({
					...row,
					skillsLoading: false,
					skillsError: getError instanceof Error ? getError.message : 'Skill membership could not be resolved.',
				}));
				throw getError;
			}
		},
		[updatePluginRow]
	);

	const refreshPlugin = useCallback(
		async (plugin: PluginListItem) => {
			loadedPluginsRef.current.add(pluginKey(plugin));
			try {
				await skillManagementAPI.refreshSkillPluginSources(plugin.ref);
			} finally {
				await refresh();
			}
		},
		[refresh]
	);

	const togglePlugin = useCallback(
		async (plugin: PluginListItem, enabled: boolean) => {
			await skillManagementAPI.setSkillPluginEnabled(plugin.ref, plugin.revision, enabled);
			await reloadAfterMutation('Plugin enablement change');
		},
		[reloadAfterMutation]
	);

	const toggleSkill = useCallback(
		async (skill: StoreSkillListItem, enabled: boolean) => {
			await skillManagementAPI.setSkillEnabled(skill.ref, skill.revision, enabled);
			await reloadAfterMutation('Skill enablement change');
		},
		[reloadAfterMutation]
	);

	const attachExisting = useCallback(
		async (plugin: PluginListItem, skill: StoreSkillListItem) => {
			await skillManagementAPI.attachSkillArtifactToPlugin({
				plugin: plugin.ref,
				expectedRevision: plugin.revision,
				artifact: skill.ref,
			});
			await reloadAfterMutation('Skill attachment');
		},
		[reloadAfterMutation]
	);

	const attachPath = useCallback(
		async (plugin: PluginListItem, path: string) => {
			const result = await skillManagementAPI.addSkillPathAndAttach(plugin, path);
			await reloadAfterMutation('Skill path registration');
			if (result.warning) {
				setAlert(result.warning);
			}
		},
		[reloadAfterMutation]
	);

	const detachSkill = useCallback(
		async (plugin: PluginListItem, skill: StoreSkillListItem) => {
			await skillManagementAPI.detachSkillFromPlugin(plugin, skill);
			await reloadAfterMutation('Skill detachment');
		},
		[reloadAfterMutation]
	);

	const deleteSkillFromPlugin = useCallback(
		async (plugin: PluginListItem, skill: StoreSkillListItem) => {
			const result = await skillManagementAPI.deleteSkillFromPlugin(plugin, skill);
			await reloadAfterMutation('Skill removal');
			if (result.warning) {
				setAlert(result.warning);
			}
		},
		[reloadAfterMutation]
	);

	const purgeSkill = useCallback(
		async (skill: StoreSkillListItem) => {
			await skillManagementAPI.purgeSkill(skill.ref, skill.revision);
			await reloadAfterMutation('Managed Artifact deletion');
		},
		[reloadAfterMutation]
	);

	const confirmPurgeUnattachedSkill = async () => {
		const skill = skillToPurge;
		if (!skill || purging) {
			return;
		}

		setPurging(true);
		try {
			await purgeSkill(skill);
			setSkillToPurge(null);
		} catch (cause) {
			setAlert(getErrorMessage(cause, 'Managed Artifact could not be deleted.'));
		} finally {
			setPurging(false);
		}
	};

	const deletePlugin = useCallback(
		async (plugin: PluginListItem) => {
			await skillManagementAPI.deleteSkillPlugin({
				plugin: plugin.ref,
				expectedRevision: plugin.revision,
			});
			await reloadAfterMutation('Plugin deletion');
		},
		[reloadAfterMutation]
	);

	const createPlugin = useCallback(
		async (name: string, displayName: string, description?: string) => {
			await skillManagementAPI.createSkillPlugin({
				rootID: defaultCreationRootID,
				name,
				displayName,
				description,
			});
			await reloadAfterMutation('Plugin creation');
		},
		[defaultCreationRootID, reloadAfterMutation]
	);

	const sourceGroups = useMemo(
		() => groupSkillsBySource(data.allSkills).filter(group => sourceHealthPresentation(group.health).tone !== 'none'),
		[data.allSkills]
	);
	const matchingSkills = data.allSkills.filter(skill =>
		skillMatchesManagementFilter(skill, data.presentations[artifactRefKey(skill.ref)], filter)
	);
	const unattachedSkills = matchingSkills.filter(skill => {
		const memberships = data.presentations[artifactRefKey(skill.ref)]?.memberships;
		return !sourceHealthIsUnavailable(skill.sourceHealth) && Array.isArray(memberships) && memberships.length === 0;
	});
	const membershipUnavailableSkills = matchingSkills.filter(skill => {
		const memberships = data.presentations[artifactRefKey(skill.ref)]?.memberships;
		return sourceHealthIsUnavailable(skill.sourceHealth) || !Array.isArray(memberships);
	});
	const knownTags = [
		...new Set(data.allSkills.flatMap(skill => data.presentations[artifactRefKey(skill.ref)]?.document?.tags ?? [])),
	].toSorted((left, right) => left.localeCompare(right));
	const instructionCount = data.allSkills.filter(
		skill => data.presentations[artifactRefKey(skill.ref)]?.summary?.Insert === SkillInsert.Instructions
	).length;
	const templateCount = data.allSkills.filter(
		skill => data.presentations[artifactRefKey(skill.ref)]?.summary?.Insert === SkillInsert.UserMessage
	).length;

	if (isLoading && !hasResolved) {
		return <Loader text="Loading Skill Plugins..." />;
	}

	return (
		<PageFrame>
			<div className="flex size-full flex-col items-center overflow-hidden">
				<ManagementPageHeader
					title="Skills and Templates"
					description="Manage Skill Plugins, managed SKILL.md files, filesystem Skill paths, and user-message templates."
					actions={
						<>
							<button
								type="button"
								className="btn btn-ghost rounded-xl"
								disabled={isRefreshing}
								onClick={handleRefreshSources}
							>
								<LuRefreshCw size={17} className={isRefreshing ? 'animate-spin' : undefined} />
								Refresh
							</button>

							<button
								type="button"
								className="btn btn-ghost rounded-xl"
								disabled={roots.length === 0}
								onClick={() => {
									setIsDirectoryRegistrationOpen(true);
								}}
							>
								<LuFolderPlus size={17} />
								Import Skills
							</button>

							<button
								type="button"
								className="btn btn-ghost rounded-xl"
								onClick={() => {
									setIsCreatePluginOpen(true);
								}}
							>
								<LuPlus size={17} />
								Add Plugin
							</button>
						</>
					}
				/>

				<ManagementPageContent>
					<div className="grid gap-2 sm:grid-cols-3">
						{[
							{ label: 'Instruction Skills', count: instructionCount, insert: SkillInsert.Instructions },
							{ label: 'Templates', count: templateCount, insert: SkillInsert.UserMessage },
							{ label: 'Known tags', count: knownTags.length, insert: SkillManagementInsertFilter.All },
						].map(card => (
							<button
								key={card.label}
								type="button"
								className="bg-base-100 border-base-300 rounded-2xl border p-3 text-left"
								onClick={() => {
									setFilter(previous => ({ ...previous, insert: card.insert }));
								}}
							>
								<span className="block text-xs">{card.label}</span>
								<strong className="text-lg">{card.count}</strong>
							</button>
						))}
					</div>
					{knownTags.length > 0 ? (
						<div className="flex flex-wrap gap-1" aria-label="Known Skill tags">
							{knownTags.map(tag => (
								<button
									key={tag}
									type="button"
									className="badge badge-ghost cursor-pointer"
									onClick={() => {
										setFilter(previous => ({ ...previous, tags: [tag] }));
									}}
								>
									{tag}
								</button>
							))}
						</div>
					) : null}
					<div className="bg-base-100 border-base-300 grid gap-3 rounded-2xl border p-3 sm:grid-cols-3">
						<label className="input flex items-center gap-2 rounded-xl">
							<LuSearch size={14} />
							<input
								type="search"
								value={filter.query}
								onChange={event => {
									setFilter(previous => ({
										...previous,
										query: event.currentTarget.value,
									}));
								}}
								placeholder="Search names, descriptions, tags, arguments…"
								aria-label="Search Skills"
							/>
						</label>
						<Dropdown<SkillManagementFilter['insert']>
							dropdownItems={skillInsertDropdownItems}
							orderedKeys={skillInsertDropdownKeys}
							selectedKey={filter.insert}
							onChange={insert => {
								setFilter(previous => ({
									...previous,
									insert,
								}));
							}}
							filterDisabled={false}
							title="Skill behavior filter"
							getDisplayName={insert => skillInsertDropdownLabels[insert]}
						/>
						<input
							className="input rounded-xl"
							value={filter.tags.join(', ')}
							onChange={event => {
								const value = event.currentTarget.value;
								setFilter(previous => ({
									...previous,
									tags: value
										.split(',')
										.map(tag => tag.trim())
										.filter(Boolean),
								}));
							}}
							placeholder="Tags, comma separated"
							aria-label="Skill tag filter"
						/>
						<div className="text-base-content/60 text-xs sm:col-span-3">
							{matchingSkills.length} matching Skill{matchingSkills.length === 1 ? '' : 's'}. Tags and arguments are
							searchable for verified Skill documents. Availability details are shown in Skill Details.
						</div>
					</div>
					{error ? (
						<ResourceError
							title="Skill management data could not be loaded"
							error={error}
							isRetrying={isRefreshing}
							onRetry={refresh}
						/>
					) : null}

					{sourceGroups.length > 0 ? (
						<section className="space-y-2" aria-label="Skill source health">
							{sourceGroups.map(group => {
								const refreshKey = `source:${group.key}:refresh`;

								return (
									<SourceHealthNotice
										key={group.key}
										health={group.health}
										sourceLabel={`${group.skills.length} Skill${group.skills.length === 1 ? '' : 's'} from one source`}
										disabled={isPending(refreshKey)}
										onRefresh={() => {
											void runAction(refreshKey, () => refreshSkillSource(group.rootID, group.sourceID)).catch(
												(cause: unknown) => {
													setAlert(getErrorMessage(cause, 'The Skill source could not be refreshed.'));
												}
											);
										}}
									/>
								);
							})}
						</section>
					) : null}

					{data.plugins.length === 0 && !error ? (
						<p className="mt-8 text-center text-sm">No Skill Plugins are currently available.</p>
					) : null}

					<div className="text-base-content/70 border-base-content/10 bg-base-100 rounded-2xl border p-3 text-sm">
						{data.allSkills.length} discovered Skill{data.allSkills.length === 1 ? '' : 's'} are known across your
						configured sources. Use “Attach Existing” to add an existing Skill to a Plugin.
					</div>

					{data.plugins.map(row => (
						<SkillPluginCard
							key={pluginKey(row.plugin)}
							plugin={row.plugin}
							skills={row.skills}
							allSkills={data.allSkills}
							presentations={data.presentations}
							filter={filter}
							onReload={refresh}
							skillsLoaded={row.skillsLoaded}
							skillsLoading={row.skillsLoading}
							skillsError={row.skillsError}
							onLoadSkills={loadPluginSkills}
							onRefresh={() => refreshPlugin(row.plugin)}
							onTogglePlugin={togglePlugin}
							onToggleSkill={toggleSkill}
							onAttachExisting={attachExisting}
							onRefreshSkillSource={skill => refreshSkillSource(skill.ref.rootID, skill.sourceID)}
							onAttachPath={attachPath}
							onDetachSkill={detachSkill}
							onDeleteSkill={deleteSkillFromPlugin}
							onDeletePlugin={deletePlugin}
							onError={setAlert}
						/>
					))}

					<section className="space-y-3">
						<h2 className="text-sm font-semibold">Not assigned to a Skill Plugin</h2>
						{unattachedSkills.length === 0 ? (
							<p className="text-base-content/60 text-sm">No explicitly unassigned Skills match these filters.</p>
						) : null}
						{unattachedSkills.map(skill => (
							<div
								key={artifactRefKey(skill.ref)}
								className="bg-base-100 border-base-content/10 rounded-2xl border p-3"
							>
								<div className="font-medium">{skill.displayName || skill.name}</div>
								<div className="text-base-content/60 mt-1 text-xs">
									<StatusBadge tone="neutral">Not assigned to a Skill Plugin</StatusBadge>{' '}
									{skill.builtIn ? 'Built-in Skill' : skill.managed ? 'Managed Skill' : 'Imported Skill'} ·{' '}
									{skill.state}
								</div>
								<div className="mt-3 flex flex-wrap gap-2">
									<button
										type="button"
										className="btn btn-sm rounded-xl"
										onClick={() => {
											setSkillToView(skill);
										}}
									>
										View
									</button>
									<button
										type="button"
										className="btn btn-sm rounded-xl"
										disabled={isPending(`orphan:${artifactRefKey(skill.ref)}:toggle`)}
										onClick={() => {
											handleUnattachedSkillToggle(skill);
										}}
									>
										{skill.enabled ? 'Disable' : 'Enable'}
									</button>
									{skill.managed && !skill.builtIn ? (
										<button
											type="button"
											className="btn btn-sm rounded-xl"
											disabled={purging || sourceHealthIsUnavailable(skill.sourceHealth)}
											title={
												sourceHealthIsUnavailable(skill.sourceHealth)
													? 'Managed package deletion requires a readable Skill source.'
													: undefined
											}
											onClick={() => {
												setSkillToPurge(skill);
											}}
										>
											Delete Skill
										</button>
									) : null}
								</div>
								<p className="text-base-content/60 mt-2 text-xs">
									Use Attach Existing on a Plugin to attach this Skill. External source files are not deleted by
									detachment.
								</p>
							</div>
						))}
					</section>

					<section className="space-y-3">
						<h2 className="text-sm font-semibold">Membership status unavailable</h2>
						{membershipUnavailableSkills.length === 0 ? (
							<p className="text-base-content/60 text-sm">
								All matching Skills have an explicit Plugin membership result.
							</p>
						) : null}
						{membershipUnavailableSkills.map(skill => (
							<div
								key={artifactRefKey(skill.ref)}
								className="bg-base-100 border-base-content/10 rounded-2xl border p-3"
							>
								<div className="flex flex-wrap items-center gap-2">
									<div className="font-medium">{skill.displayName || skill.name}</div>
									<StatusBadge tone="warning">Membership status unavailable</StatusBadge>
									{sourceHealthIsUnavailable(skill.sourceHealth) ? (
										<StatusBadge tone="warning">Source unavailable</StatusBadge>
									) : null}
								</div>
								<div className="text-base-content/60 mt-1 text-xs">
									{skill.builtIn ? 'Built-in Skill' : skill.managed ? 'Managed Skill' : 'Imported Skill'} ·{' '}
									{skill.state}
								</div>
								<div className="mt-3 flex flex-wrap gap-2">
									<button
										type="button"
										className="btn btn-sm rounded-xl"
										onClick={() => {
											setSkillToView(skill);
										}}
									>
										View
									</button>
									<button
										type="button"
										className="btn btn-sm rounded-xl"
										disabled={isPending(`orphan:${artifactRefKey(skill.ref)}:toggle`)}
										onClick={() => {
											handleUnattachedSkillToggle(skill);
										}}
									>
										{skill.enabled ? 'Disable' : 'Enable'}
									</button>
								</div>
							</div>
						))}
					</section>
				</ManagementPageContent>

				<ManagementPluginCreateModal
					isOpen={isCreatePluginOpen}
					title="Add Skill Plugin"
					entityLabel="Skill Plugin"
					onClose={() => {
						setIsCreatePluginOpen(false);
					}}
					onSubmit={createPlugin}
					existingSlugs={data.plugins
						.filter(row => !defaultCreationRootID || row.plugin.ref.rootID === defaultCreationRootID)
						.map(row => row.plugin.name)}
					existingDisplayNames={data.plugins
						.filter(row => !defaultCreationRootID || row.plugin.ref.rootID === defaultCreationRootID)
						.map(row => row.plugin.displayName || row.plugin.name)}
					failureMessage="Skill Plugin could not be created."
				/>

				<SkillDetailsModal
					isOpen={skillToView !== null}
					skill={skillToView ? skillDetailsSubjectFromStoreSkill(skillToView) : null}
					showPreview
					onClose={() => {
						setSkillToView(null);
					}}
					onRefreshSource={
						skillToView ? () => refreshSkillSource(skillToView.ref.rootID, skillToView.sourceID) : undefined
					}
				/>

				<DeleteConfirmationModal
					isOpen={skillToPurge !== null}
					onClose={() => {
						if (!purging) {
							setSkillToPurge(null);
						}
					}}
					onConfirm={confirmPurgeUnattachedSkill}
					title="Delete Unattached Managed Skill"
					message={`Permanently delete "${skillToPurge?.displayName || skillToPurge?.name || ''}"? Memberships are checked again before deletion.`}
					confirmButtonText={purging ? 'Deleting...' : 'Delete'}
				/>

				<SkillDirectoryRegistrationModal
					key={`skill-directory:${isDirectoryRegistrationOpen ? 'open' : 'closed'}:${roots
						.map(root => root.rootID)
						.join('|')}`}
					isOpen={isDirectoryRegistrationOpen}
					roots={roots}
					plugins={data.plugins.map(row => row.plugin)}
					onWarning={setAlert}
					onClose={() => {
						setIsDirectoryRegistrationOpen(false);
					}}
					onRegistered={refresh}
				/>

				<ActionDeniedAlertModal
					isOpen={Boolean(alert)}
					onClose={() => {
						setAlert('');
					}}
					message={alert}
				/>
			</div>
		</PageFrame>
	);
}
