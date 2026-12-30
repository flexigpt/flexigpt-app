import { useMemo, useState } from 'react';
import { LuCheck, LuCircleAlert, LuRefreshCw, LuX } from 'react-icons/lu';

import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalSection } from '@/appsdk/app/components/modal/modal_section';
import { useModalDialogController } from '@/appsdk/app/components/modal/use_dialog_controller';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';
import { sourceHealthIsUnavailable } from '@/appsdk/artifacts/lib/source_health';
import { SourceHealthNotice } from '@/appsdk/artifacts/components/source_health_notice';

import type {
	WorkspaceConversationResourceSelectionRef,
	WorkspacePromptContribution,
	WorkspaceSkill,
} from '@/appsdk/workspaces/spec/workspace';
import { WorkspaceInsertTarget } from '@/appsdk/workspaces/spec/workspace';
import { workspacePathParts } from '@/appsdk/workspaces/lib/workspace_contents_utils';
import { workspaceDisplayName, workspaceRuntimeSourceIssue } from '@/appsdk/workspaces/lib/workspace_presentation';
import type { WorkspaceContributionSourceSubject } from '@/appsdk/workspaces/components/workspace_contribution_details_modal';
import type { ComposerWorkspaceController } from '@/appsdk/workspaces/components/workspacecomposer/hooks/use_composer_workspace';
import { WorkspaceContents } from '@/appsdk/workspaces/components/workspace_contents';
import { WorkspaceSource } from '@/appsdk/workspaces/components/workspace_source';

interface WorkspaceSelectionModalProps {
	isOpen: boolean;
	onClose: () => void;
	state: ComposerWorkspaceController;
	activeSkillRefs: ArtifactRef[];
	isInputLocked?: boolean;
	onOpenContributionDetails?: (subject: WorkspaceContributionSourceSubject) => void;
}

interface MissingSelection {
	key: string;
	type: string;
	ref: WorkspaceConversationResourceSelectionRef;
	remove: () => void | Promise<void>;
}

function capabilityTypeLabel(type: string): string {
	switch (type) {
		case 'text':
			return 'Repository file';
		case 'skill':
			return 'Skill';
		case 'mcp':
			return 'MCP server';
		case 'agent':
			return 'Agent';
		case 'model':
			return 'Model';
		case 'tool':
			return 'Tool';
		default:
			return type;
	}
}

function missingSelectionLabel(ref: WorkspaceConversationResourceSelectionRef): string {
	if (ref.name) {
		return ref.name;
	}

	const path = workspacePathParts(ref.locator);
	return path.name || 'Previously selected item';
}

function WorkspaceDirectorySelectionModalContent({
	state,
	activeSkillRefs,
	isInputLocked = false,
	onOpenContributionDetails,
}: Omit<WorkspaceSelectionModalProps, 'isOpen' | 'onClose'>) {
	const { requestClose } = useModalDialogController();
	const [actionError, setActionError] = useState('');

	const runtimeSourceIssue = state.workspace ? workspaceRuntimeSourceIssue(state.workspace.directory) : undefined;
	const directorySourceUnavailable = state.workspace
		? sourceHealthIsUnavailable(state.workspace.directory.directorySource.health)
		: false;
	const activeSkillIDs = useMemo(() => new Set(activeSkillRefs.map(value => artifactRefKey(value))), [activeSkillRefs]);
	const workspaceName =
		(state.workspace ? workspaceDisplayName(state.workspace.directory, state.workspace.workspace) : undefined) ||
		state.selection?.displayName ||
		'Unavailable Workspace';

	const missingSelections: MissingSelection[] = [
		...state.missingContextRefs.map(ref => ({
			key: `context:${artifactRefKey(ref.artifact)}`,
			type: 'Repository file',
			ref,
			remove: () => {
				state.removeContextRef(ref.artifact);
			},
		})),
		...state.missingSkillRefs.map(ref => ({
			key: `skill:${artifactRefKey(ref.artifact)}`,
			type: 'Skill',
			ref,
			remove: () => state.removeSkillRef(ref.artifact),
		})),
		...state.missingMCPRefs.map(ref => ({
			key: `mcp:${artifactRefKey(ref.artifact)}`,
			type: 'MCP server',
			ref,
			remove: () => {
				state.removeMCPRef(ref.artifact);
			},
		})),
	];

	const runAsyncAction = (action: () => Promise<void>, fallback: string) => {
		setActionError('');
		void action().catch((error: unknown) => {
			setActionError(error instanceof Error ? error.message : fallback);
		});
	};

	return (
		<div className="modal-box bg-base-200 flex max-h-[88vh] w-[calc(100%-1rem)] max-w-5xl flex-col overflow-hidden rounded-2xl p-0">
			<ModalHeader
				title="Workspace contents"
				description={`Choose what ${workspaceName} adds to this conversation. Repository-relative paths are shown below.`}
				onClose={requestClose}
			/>

			<div className="app-scrollbar-thin min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
				{actionError ? (
					<div className="alert alert-error rounded-2xl text-sm">
						<LuCircleAlert size={14} />
						<span>{actionError}</span>
					</div>
				) : null}

				{state.selectionError ? (
					<div className="alert alert-warning rounded-2xl text-sm">
						<LuCircleAlert size={14} />
						<span>{state.selectionError}</span>
					</div>
				) : null}

				{state.changedCount > 0 ? (
					<div className="alert alert-info rounded-2xl text-sm">
						<LuCircleAlert size={14} />
						<span>
							{state.changedCount} saved item{state.changedCount === 1 ? ' has' : 's have'} changed since this
							conversation selected them. Use Current Contents to accept the latest versions.
						</span>
					</div>
				) : null}

				{state.workspace ? (
					<>
						<SourceHealthNotice
							health={state.workspace.directory.directorySource.health}
							sourceLabel="Workspace directory source"
							onRefresh={() => {
								runAsyncAction(() => state.refreshSelectedWorkspace(), 'The Workspace could not be refreshed.');
							}}
						/>
						<SourceHealthNotice
							health={state.workspace.directory.policyHealth}
							sourceLabel="Workspace policy source"
							onRefresh={() => {
								runAsyncAction(() => state.refreshSelectedWorkspace(), 'The Workspace could not be refreshed.');
							}}
						/>
					</>
				) : null}

				{state.workspace ? (
					directorySourceUnavailable ? null : (
						<WorkspaceSource
							directory={state.workspace.directory.ref}
							workspace={{
								rootID: state.workspace.workspace.workspace.artifact.rootID,
								artifactID: state.workspace.workspace.workspace.artifact.id,
							}}
						/>
					)
				) : null}

				{state.plan && !runtimeSourceIssue ? (
					<WorkspaceContents
						plan={state.plan}
						selection={{
							selectedContextIDs: state.selectedContextIDs,
							selectedSkillIDs: state.selectedSkillIDs,
							selectedMCPIDs: state.selectedMCPIDs,
							activeSkillIDs,
						}}
						disabled={isInputLocked}
						onToggleContext={(context, selected) => {
							state.toggleContext(context, selected);
						}}
						onToggleSkill={(skill, selected) => {
							runAsyncAction(() => state.toggleSkill(skill, selected), 'The Skill selection could not be changed.');
						}}
						onSetSkillActive={(skill, active) => {
							runAsyncAction(() => state.setSkillActive(skill, active), 'The active Skill state could not be changed.');
						}}
						onToggleMCP={(server, selected) => {
							state.toggleMCP(server, selected);
						}}
						onViewContext={(context: WorkspacePromptContribution) => {
							onOpenContributionDetails?.({
								kind: 'text',
								artifact: context.artifact,
								title:
									context.insert === WorkspaceInsertTarget.Instructions
										? 'Repository instructions'
										: 'Repository reference files',
							});
						}}
						onViewSkill={(skill: WorkspaceSkill) => {
							onOpenContributionDetails?.({
								kind: 'skill',
								artifact: skill.artifact,
								title: skill.displayName || skill.name,
							});
						}}
						onViewMCP={server => {
							onOpenContributionDetails?.({
								kind: 'mcp',
								artifact: server.artifact,
								title: server.displayName || server.name,
							});
						}}
						renderMCPAction={() => null}
					/>
				) : runtimeSourceIssue ? (
					<div className="alert alert-warning rounded-2xl text-sm">
						<LuCircleAlert size={14} />
						<span>{runtimeSourceIssue.message}. Runtime Workspace contents are unavailable.</span>
					</div>
				) : (
					<div className="text-base-content/60 rounded-2xl border border-dashed p-4 text-sm">
						Workspace contents are not currently available.
					</div>
				)}

				{missingSelections.length > 0 ? (
					<ModalSection
						title="Saved items no longer available"
						description="Remove unavailable saved items or refresh the Workspace before sending."
					>
						<div className="space-y-2">
							{missingSelections.map(item => {
								const path = workspacePathParts(item.ref.locator);

								return (
									<div
										key={item.key}
										className="border-warning/40 bg-warning/10 flex items-center gap-3 rounded-2xl border p-3"
									>
										<div className="min-w-0 grow">
											<div className="flex flex-wrap items-center gap-2">
												<div className="truncate text-sm font-medium">{missingSelectionLabel(item.ref)}</div>
												<span className="badge badge-warning badge-xs">{item.type}</span>
											</div>
											{path.path ? (
												<div className="text-base-content/60 mt-1 truncate font-mono text-xs">{path.path}</div>
											) : null}
										</div>

										<button
											type="button"
											className="btn btn-ghost btn-sm text-error rounded-xl"
											disabled={isInputLocked}
											onClick={() => {
												setActionError('');
												void (async () => {
													try {
														await item.remove();
													} catch (error) {
														setActionError(
															error instanceof Error ? error.message : 'The unavailable item could not be removed.'
														);
													}
												})();
											}}
										>
											<LuX size={14} />
											Remove
										</button>
									</div>
								);
							})}
						</div>
					</ModalSection>
				) : null}

				{state.capabilityIssues.length > 0 ? (
					<ModalSection
						title="Items that need attention"
						description="Other available Workspace content remains usable."
					>
						<div className="space-y-2">
							{state.capabilityIssues.map((issue, index) => (
								<div
									key={`${issue.path}:${issue.type}:${issue.name || ''}:${index}`}
									className="border-warning/40 bg-warning/10 rounded-2xl border p-3 text-sm"
								>
									<div className="flex flex-wrap items-center gap-2">
										<span className="badge badge-warning badge-xs">{capabilityTypeLabel(issue.type)}</span>
										<div className="font-medium">{issue.name || `Required ${capabilityTypeLabel(issue.type)}`}</div>
									</div>
									<div className="text-base-content/70 mt-1 text-xs">
										{issue.message || `This item is currently ${issue.status}.`}
									</div>
								</div>
							))}
						</div>
					</ModalSection>
				) : null}
			</div>

			<ModalActions>
				<button
					type="button"
					className="btn btn-ghost rounded-xl"
					disabled={isInputLocked || state.selectionLoading}
					onClick={() => {
						runAsyncAction(() => state.refreshSelectedWorkspace(), 'The Workspace could not be refreshed.');
					}}
				>
					<LuRefreshCw size={14} />
					Refresh Workspace
				</button>
				<button
					type="button"
					className="btn btn-ghost rounded-xl"
					disabled={isInputLocked || state.selectionLoading || !state.plan}
					onClick={() => {
						runAsyncAction(
							() => state.updateSelectionFromCurrentContents(),
							'The current Workspace contents could not be selected.'
						);
					}}
				>
					<LuCheck size={14} />
					Use Current Contents
				</button>
				<button
					type="button"
					className="btn btn-primary rounded-xl"
					onClick={() => {
						requestClose();
					}}
				>
					Done
				</button>
			</ModalActions>
		</div>
	);
}

export function WorkspaceDirectorySelectionModal(props: WorkspaceSelectionModalProps) {
	if (!props.isOpen) {
		return null;
	}

	return (
		<ModalDialog isOpen onClose={props.onClose} blockCancel>
			<WorkspaceDirectorySelectionModalContent {...props} />
		</ModalDialog>
	);
}
