import { useMemo, useState } from 'react';
import { LuCircleAlert, LuFileText, LuPlay, LuRefreshCw } from 'react-icons/lu';

import { skillAppAPI } from '@/appsdk/app/spec/appapi';
import { MarkdownContent } from '@/appsdk/app/components/markdown/presets/full';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { ModalSection } from '@/appsdk/app/components/modal/modal_section';

import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import { sourceHealthIsUnavailable } from '@/appsdk/artifacts/lib/source_health';
import { SourceHealthNotice } from '@/appsdk/artifacts/components/source_health_notice';
import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';

import type { SkillArgument, SkillDocumentInput } from '@/appsdk/skills/spec/skill';
import { SkillInsert } from '@/appsdk/skills/spec/skill';
import type { LoadedSkillSource } from '@/appsdk/skills/lib/skill_artifact_source';
import type { SkillDetailsSubject } from '@/appsdk/skills/lib/skill_details_subject';
import { loadSkillArtifactSource } from '@/appsdk/skills/lib/skill_artifact_source';
import { getSkillDisplayName, getSkillSourceLabel } from '@/appsdk/skills/lib/skill_label';

interface SkillDetailsModalProps {
	isOpen: boolean;
	skill: SkillDetailsSubject | null;
	onClose: () => void;
	showPreview?: boolean;
	onRefreshSource?: () => Promise<void>;
}

function resourceFileName(location: string): string {
	const parts = location.replaceAll('\\', '/').split('/').filter(Boolean);

	return parts.at(-1) || 'Resource file';
}

function skillAvailabilityLabel(skill: SkillDetailsSubject): string {
	if (skill.sourceHealth && sourceHealthIsUnavailable(skill.sourceHealth)) {
		return 'Source unavailable';
	}

	if (skill.enabled === false) {
		return 'Disabled';
	}

	if (skill.runtimeResolved === false) {
		return 'Needs attention';
	}

	if (skill.state && skill.state !== ArtifactState.Available) {
		return 'Unavailable';
	}

	return 'Available';
}

function skillBehaviorLabel(insert?: SkillInsert): string {
	switch (insert) {
		case SkillInsert.UserMessage:
			return 'User-message template';

		case SkillInsert.Instructions:
			return 'Instruction Skill';

		default:
			return 'Skill';
	}
}

function parsePreviewArguments(raw: string): Record<string, string> {
	const trimmed = raw.trim();
	if (!trimmed) {
		return {};
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(trimmed);
	} catch {
		throw new Error('Arguments must be valid JSON.');
	}

	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('Arguments must be a JSON object.');
	}

	const output: Record<string, string> = {};

	for (const [key, value] of Object.entries(parsed)) {
		if (!key.trim()) {
			throw new Error('Argument names must not be empty.');
		}

		if (typeof value === 'string') {
			output[key] = value;
			continue;
		}

		if (typeof value === 'number' || typeof value === 'boolean') {
			output[key] = String(value);
			continue;
		}

		if (value === null) {
			output[key] = '';
			continue;
		}

		throw new Error(`Argument "${key}" must be a string, number, boolean, or null.`);
	}

	return output;
}

function previewArgumentsFromDocument(document: SkillDocumentInput): string {
	return JSON.stringify(
		Object.fromEntries((document.arguments ?? []).map(argument => [argument.name, argument.default ?? ''])),
		null,
		2
	);
}

function SkillArgumentList({ argumentsList }: { argumentsList: SkillArgument[] }) {
	if (argumentsList.length === 0) {
		return <div className="text-base-content/60 text-sm">This Skill has no declared arguments.</div>;
	}

	return (
		<div className="space-y-2">
			{argumentsList.map(argument => (
				<div key={argument.name} className="border-base-300 bg-base-100 rounded-xl border px-3 py-2 text-sm">
					<div className="font-medium">{argument.name}</div>
					{argument.description ? (
						<div className="text-base-content/70 mt-1 text-xs">{argument.description}</div>
					) : null}
					{argument.default !== undefined ? (
						<div className="text-base-content/60 mt-1 text-xs">Default: {argument.default || '(empty value)'}</div>
					) : null}
				</div>
			))}
		</div>
	);
}

function SkillPreviewSection({ skill, source }: { skill: SkillDetailsSubject; source: LoadedSkillSource }) {
	const [argumentsJSON, setArgumentsJSON] = useState(() => previewArgumentsFromDocument(source.details.document));
	const [preview, setPreview] = useState<string | null>(null);
	const [previewError, setPreviewError] = useState(false);
	const [previewLoading, setPreviewLoading] = useState(false);

	const renderPreview = () => {
		if (previewLoading) {
			return;
		}

		setPreviewLoading(true);
		setPreviewError(false);

		void Promise.resolve()
			.then(async () => {
				const argumentsValue = parsePreviewArguments(argumentsJSON);
				const selection = {
					rootID: skill.ref.rootID,
					artifactID: skill.ref.artifactID,
					expectedRevision: source.revision,
				};

				const result =
					source.details.document.insert === SkillInsert.UserMessage
						? await skillAppAPI.prepareUserMessageSkillTemplate({
								// Sessionless management preview uses the Go zero SessionID.
								// The Wails DTO still requires the field on the wire.
								sessionID: '',
								skill: selection,
								arguments: argumentsValue,
							})
						: await skillAppAPI.previewInstructionSkill({
								skill: selection,
								arguments: argumentsValue,
							});

				setPreview(result.text || '(Rendered output is empty.)');
			})
			.catch(() => {
				setPreview(null);
				setPreviewError(true);
			})
			.finally(() => {
				setPreviewLoading(false);
			});
	};

	return (
		<ModalSection
			title={source.details.document.insert === SkillInsert.UserMessage ? 'Template preview' : 'Instruction preview'}
			description="Preview is available only after SKILL.md source was explicitly loaded."
		>
			<label className="block">
				<span className="mb-1 block text-sm">Arguments JSON</span>
				<textarea
					className="textarea min-h-24 w-full rounded-xl font-mono text-xs"
					value={argumentsJSON}
					onChange={event => {
						setArgumentsJSON(event.currentTarget.value);
						setPreviewError(false);
					}}
					spellCheck={false}
				/>
			</label>

			<div className="mt-3">
				<button
					type="button"
					className="btn btn-sm btn-primary rounded-xl"
					disabled={previewLoading}
					onClick={renderPreview}
				>
					{previewLoading ? <LuRefreshCw className="animate-spin" size={14} /> : <LuPlay size={14} />}
					<span>Render preview</span>
				</button>
			</div>

			{previewError ? (
				<div className="alert alert-warning mt-3 rounded-xl text-sm">
					<LuCircleAlert size={14} />
					<span>The Skill preview could not be rendered. Check the arguments and Skill availability.</span>
				</div>
			) : null}

			{preview !== null ? (
				<div className="mt-3">
					<MarkdownContent
						documentID={`skill-preview:${skill.ref.rootID}:${skill.ref.artifactID}:${source.revision}`}
						text={preview}
						align="items-start text-left"
					/>
				</div>
			) : null}
		</ModalSection>
	);
}

function SkillDetailsModalContent({
	skill,
	onClose,
	showPreview = false,
	onRefreshSource,
}: Omit<SkillDetailsModalProps, 'isOpen'> & {
	skill: SkillDetailsSubject;
}) {
	const [source, setSource] = useState<LoadedSkillSource | null>(null);
	const [sourceRefreshError, setSourceRefreshError] = useState('');
	const [sourceRefreshing, setSourceRefreshing] = useState(false);
	const sourceLabel = skill.sourceLabel ?? getSkillSourceLabel(skill);
	const sourceDetails = source?.details;
	const sourceUnavailable = skill.sourceHealth ? sourceHealthIsUnavailable(skill.sourceHealth) : false;
	const behavior = skillBehaviorLabel(sourceDetails?.document.insert ?? skill.insert);
	const sourceTags = sourceDetails?.document.tags ?? [];
	const hasArguments = sourceDetails
		? (sourceDetails.document.arguments?.length ?? 0) > 0
		: skill.hasArguments === true;
	const hasResources = sourceDetails ? sourceDetails.resources.hasResources : skill.hasResources === true;
	const resourceNames = useMemo(
		() => [
			...new Set(
				(sourceDetails?.resources.locations ?? [])
					.map(r => {
						return resourceFileName(r);
					})
					.filter(Boolean)
			),
		],
		[sourceDetails?.resources.locations]
	);
	const diagnosticCount = sourceDetails?.artifact.diagnostics?.length ?? 0;
	const canRenderPreview = showPreview && (sourceDetails?.document.arguments?.length ?? 0) > 0;

	const refreshSource = () => {
		if (!onRefreshSource || sourceRefreshing) {
			return;
		}

		setSourceRefreshing(true);
		setSourceRefreshError('');
		void onRefreshSource()
			.catch((cause: unknown) => {
				setSourceRefreshError(cause instanceof Error ? cause.message : 'The Skill source could not be refreshed.');
			})
			.finally(() => {
				setSourceRefreshing(false);
			});
	};

	return (
		<ModalPanelLayout>
			<ModalHeader
				title={
					<span className="flex items-center gap-2">
						<LuFileText size={16} />
						<span>{getSkillDisplayName(skill)}</span>
					</span>
				}
				description={skill.description || behavior}
				onClose={onClose}
			/>

			<ModalBodyLayout className="space-y-5">
				<ModalSection title="About">
					<div className="border-base-300 bg-base-100 grid gap-3 rounded-2xl border p-3 text-sm sm:grid-cols-3">
						<div>
							<div className="text-base-content/60 text-xs">Behavior</div>
							<div className="mt-1 font-medium">{behavior}</div>
						</div>
						<div>
							<div className="text-base-content/60 text-xs">Availability</div>
							<div className="mt-1 font-medium">{skillAvailabilityLabel(skill)}</div>
						</div>
						<div>
							<div className="text-base-content/60 text-xs">Source</div>
							<span className="badge badge-ghost badge-sm mt-1">{sourceLabel}</span>
						</div>
					</div>

					{sourceTags.length > 0 ? (
						<div className="mt-3 flex flex-wrap gap-1">
							{sourceTags.map(tag => (
								<span key={tag} className="badge badge-ghost badge-sm">
									{tag}
								</span>
							))}
						</div>
					) : null}
				</ModalSection>

				{sourceRefreshError ? (
					<div className="alert alert-error rounded-xl text-sm">
						<LuCircleAlert size={14} />
						<span>{sourceRefreshError}</span>
					</div>
				) : null}

				{skill.sourceHealth ? (
					<SourceHealthNotice
						health={skill.sourceHealth}
						sourceLabel="Skill source"
						disabled={sourceRefreshing}
						onRefresh={onRefreshSource ? refreshSource : undefined}
					/>
				) : null}

				{!sourceUnavailable ? (
					<ViewArtifactSource
						label="SKILL.md"
						load={() => loadSkillArtifactSource(skill.ref, skill.revision, true)}
						onLoaded={setSource}
						note="Canonical SKILL.md is reconstructed from the verified document. Original formatting and comments are not available through this API."
					/>
				) : (
					<div className="text-base-content/65 rounded-xl border border-dashed p-3 text-sm">
						SKILL.md requires verified source bytes. Refresh or recover the source before opening it.
					</div>
				)}
				<ModalSection title="Arguments">
					{sourceDetails ? (
						<SkillArgumentList argumentsList={sourceDetails.document.arguments ?? []} />
					) : hasArguments ? (
						<div className="text-base-content/60 text-sm">
							This Skill declares arguments. Open SKILL.md source to inspect them.
						</div>
					) : (
						<div className="text-base-content/60 text-sm">No declared arguments are currently known.</div>
					)}
				</ModalSection>

				<ModalSection title="Resources">
					{sourceDetails && hasResources ? (
						<>
							{resourceNames.length > 0 ? (
								<div className="flex flex-wrap gap-1">
									{resourceNames.map(name => (
										<span key={name} className="badge badge-ghost badge-sm">
											{name}
										</span>
									))}
								</div>
							) : (
								<div className="text-base-content/60 text-sm">This Skill includes resource files.</div>
							)}

							{sourceDetails.resources.moreLocations ? (
								<div className="text-base-content/60 mt-2 text-xs">Additional resource files are available.</div>
							) : null}
						</>
					) : hasResources ? (
						<div className="text-base-content/60 text-sm">
							This Skill includes resource files. Open SKILL.md source to inspect available details.
						</div>
					) : (
						<div className="text-base-content/60 text-sm">No resources are currently known.</div>
					)}
				</ModalSection>

				{diagnosticCount > 0 ? (
					<div className="alert alert-warning rounded-xl text-sm">
						<LuCircleAlert size={14} />
						<span>
							This Skill has {diagnosticCount} source diagnostic{diagnosticCount === 1 ? '' : 's'} that need attention.
						</span>
					</div>
				) : null}

				{canRenderPreview && source ? (
					<SkillPreviewSection
						key={`${skill.ref.rootID}:${skill.ref.artifactID}:${source.revision}`}
						skill={skill}
						source={source}
					/>
				) : null}
			</ModalBodyLayout>

			<ModalActions>
				<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose}>
					Close
				</button>
			</ModalActions>
		</ModalPanelLayout>
	);
}

export function SkillDetailsModal({
	isOpen,
	skill,
	onClose,
	showPreview = false,
	onRefreshSource,
}: SkillDetailsModalProps) {
	if (!isOpen || !skill) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen={isOpen} onClose={onClose}>
			<SkillDetailsModalContent
				key={`${skill.ref.rootID}:${skill.ref.artifactID}:${skill.revision ?? 'current'}:${
					showPreview ? 'preview' : 'readonly'
				}`}
				skill={skill}
				onClose={onClose}
				showPreview={showPreview}
				onRefreshSource={onRefreshSource}
			/>
		</ModalDialogLayout>
	);
}
