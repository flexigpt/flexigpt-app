import type { SubmitEventHandler } from 'react';
import { useState } from 'react';
import { LuCircleAlert, LuFolder } from 'react-icons/lu';

import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalField } from '@/appsdk/app/components/modal/modal_field';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';

type WorkspaceDirectoryRecoveryMode = 'relocate' | 'restore';

interface WorkspaceDirectoryRecoveryModalProps {
	isOpen: boolean;
	mode: WorkspaceDirectoryRecoveryMode;
	directoryLabel?: string;
	initialRootID?: string;
	onClose: () => void;
	onRelocate?: (path: string) => Promise<void>;
	onRestore?: (rootID: string, path: string) => Promise<void>;
}

function WorkspaceDirectoryRecoveryModalContent({
	mode,
	directoryLabel,
	initialRootID,
	onClose,
	onRelocate,
	onRestore,
}: Omit<WorkspaceDirectoryRecoveryModalProps, 'isOpen'>) {
	const [path, setPath] = useState('');
	const [rootID, setRootID] = useState(initialRootID ?? '');
	const [error, setError] = useState('');
	const [saving, setSaving] = useState(false);

	const restore = mode === 'restore';
	const title = restore ? 'Restore Removed Workspace' : 'Relocate Workspace Directory';
	const description = restore
		? 'Restoring creates fresh source-backed Artifact identities. Existing saved Artifact selections remain invalid.'
		: 'Relocation preserves the Workspace Root, directory Source, Artifact IDs, local enablement, and preferences.';

	const chooseDirectory = async () => {
		try {
			const selected = await hostAppAPI.pickDirectoryPath();
			if (selected) {
				setPath(selected);
			}
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'The directory picker could not be opened.');
		}
	};

	const submit: SubmitEventHandler<HTMLFormElement> = event => {
		event.preventDefault();

		const selectedPath = path.trim();
		const selectedRootID = rootID.trim();

		if (!selectedPath) {
			setError('Choose or enter a repository directory.');
			return;
		}
		if (restore && !selectedRootID) {
			setError('Workspace Root ID is required to restore a removed Workspace.');
			return;
		}

		setSaving(true);
		setError('');

		void (async () => {
			if (restore) {
				if (!onRestore) {
					throw new Error('Workspace restoration is unavailable.');
				}
				await onRestore(selectedRootID, selectedPath);
				return;
			}

			if (!onRelocate) {
				throw new Error('Workspace relocation is unavailable.');
			}
			await onRelocate(selectedPath);
		})()
			.then(onClose)
			.catch((cause: unknown) => {
				setError(cause instanceof Error ? cause.message : 'Workspace recovery failed.');
			})
			.finally(() => {
				setSaving(false);
			});
	};

	return (
		<ModalPanelLayout width="compact">
			<ModalHeader title={title} description={description} onClose={onClose} closeDisabled={saving} />

			<form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
				<ModalBodyLayout>
					{error ? (
						<div className="alert alert-error rounded-2xl text-sm">
							<LuCircleAlert size={14} />
							<span>{error}</span>
						</div>
					) : null}

					{directoryLabel ? (
						<div className="border-base-content/10 bg-base-100 rounded-2xl border p-3 text-sm">
							<div className="text-base-content/60 text-xs">Workspace</div>
							<div className="mt-1 font-medium">{directoryLabel}</div>
						</div>
					) : null}

					{restore ? (
						<ModalField label="Workspace Root ID" htmlFor="restore-workspace-root-id" required>
							<input
								id="restore-workspace-root-id"
								className="input w-full rounded-xl font-mono text-xs"
								value={rootID}
								disabled={saving}
								onChange={event => {
									setRootID(event.currentTarget.value);
								}}
								placeholder="Existing removed Workspace Root ID"
								autoComplete="off"
								spellCheck={false}
							/>
						</ModalField>
					) : null}

					<ModalField label="Repository" htmlFor="workspace-recovery-path" required>
						<div className="flex gap-2">
							<input
								id="workspace-recovery-path"
								className="input min-w-0 grow rounded-xl font-mono text-xs"
								value={path}
								disabled={saving}
								onChange={event => {
									setPath(event.currentTarget.value);
								}}
								placeholder="/path/to/repository"
								autoComplete="off"
								spellCheck={false}
							/>
							<button type="button" className="btn btn-ghost rounded-xl" disabled={saving} onClick={chooseDirectory}>
								<LuFolder size={14} />
								Choose
							</button>
						</div>
					</ModalField>
				</ModalBodyLayout>

				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" disabled={saving} onClick={onClose}>
						Cancel
					</button>
					<button type="submit" className="btn btn-primary rounded-xl" disabled={saving}>
						{saving ? 'Saving...' : restore ? 'Restore Workspace' : 'Relocate Workspace'}
					</button>
				</ModalActions>
			</form>
		</ModalPanelLayout>
	);
}

export function WorkspaceDirectoryRecoveryModal(props: WorkspaceDirectoryRecoveryModalProps) {
	if (!props.isOpen) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen onClose={props.onClose} blockCancel>
			<WorkspaceDirectoryRecoveryModalContent {...props} />
		</ModalDialogLayout>
	);
}
