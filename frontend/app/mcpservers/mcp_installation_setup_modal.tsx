import type { SubmitEventHandler } from 'react';
import { useCallback, useState } from 'react';
import { FiAlertCircle } from 'react-icons/fi';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type { MCPServerSetupView, MCPSetupSubmissionValue } from '@/appsdk/mcps/spec/mcp';
import { Loader } from '@/appsdk/app/components/loader';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalField } from '@/appsdk/app/components/modal/modal_field';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { useModalDialogController } from '@/appsdk/app/components/modal/use_dialog_controller';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { throwIfAborted } from '@/appsdk/app/lib/async_utils';
import { MCPInputKind } from '@/appsdk/mcps/spec/mcp';

import { ManagementResourceError } from '@/managementsdk/app/components/managementui/management_resource_error';
import { mcpManagementAPI } from '@/managementsdk/app/spec/managementapi';

interface MCPInstallationSetupModalProps {
	isOpen: boolean;
	artifact: ArtifactRef | null;
	displayName: string;
	onClose: () => void;
	onSaved?: () => void | Promise<void>;
	onSubmit?: (values: Record<string, MCPSetupSubmissionValue>, reset: boolean) => Promise<void>;
}

interface InputDraft {
	value: string;
	clientID: string;
	clientSecret: string;
}

function emptyInput(): InputDraft {
	return { value: '', clientID: '', clientSecret: '' };
}

function inputKindLabel(kind: MCPInputKind): string {
	switch (kind) {
		case MCPInputKind.Secret:
			return 'Secret';
		case MCPInputKind.OAuthClientCredentials:
			return 'OAuth client credentials';
		case MCPInputKind.Path:
			return 'Path';
		default:
			return 'Text';
	}
}

function MCPInstallationForm({
	setup,
	onSubmit,
	onSaved,
}: {
	setup: MCPServerSetupView;
	onSubmit?: MCPInstallationSetupModalProps['onSubmit'];
	onSaved?: MCPInstallationSetupModalProps['onSaved'];
}) {
	const [rows, setRows] = useState<Record<string, InputDraft>>({});
	const [reset, setReset] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState('');
	const { requestClose, unmountingRef } = useModalDialogController();

	const update = (name: string, patch: Partial<InputDraft>) => {
		setRows(previous => ({
			...previous,
			[name]: { ...(previous[name] ?? emptyInput()), ...patch },
		}));
	};

	const submit: SubmitEventHandler<HTMLFormElement> = async event => {
		event.preventDefault();
		event.stopPropagation();
		if (saving) {
			return;
		}

		const values: Record<string, MCPSetupSubmissionValue> = Object.fromEntries(
			setup.inputs.map(input => {
				const row = rows[input.name] ?? emptyInput();
				const value: MCPSetupSubmissionValue =
					input.declaration.kind === MCPInputKind.OAuthClientCredentials
						? { clientID: row.clientID, clientSecret: row.clientSecret }
						: { value: row.value };
				return [input.name, value];
			})
		);

		setSaving(true);
		setError('');
		try {
			if (onSubmit) {
				await onSubmit(values, reset);
			} else {
				await mcpManagementAPI.applyMCPServerSetup(setup.server, values, reset);
			}
			await onSaved?.();
			if (!unmountingRef.current) {
				requestClose(true);
			}
		} catch (cause) {
			if (!unmountingRef.current) {
				setError(cause instanceof Error ? cause.message : 'MCP setup could not be saved.');
			}
		} finally {
			if (!unmountingRef.current) {
				setSaving(false);
			}
		}
	};

	return (
		<ModalPanelLayout width="compact">
			<ModalHeader
				title={`Configure ${setup.displayName || 'MCP server'}`}
				description="Installation values are saved by the backend. Stored secret values are never displayed."
				onClose={requestClose}
				closeDisabled={saving}
			/>
			<form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col" aria-busy={saving}>
				<ModalBodyLayout className="space-y-4">
					{setup.note ? <p className="bg-base-100 rounded-xl p-3 text-sm">{setup.note}</p> : null}
					{error ? (
						<div className="alert alert-error rounded-xl text-sm" role="alert">
							<FiAlertCircle size={14} />
							<span>{error}</span>
						</div>
					) : null}
					{setup.inputs.map(input => {
						const row = rows[input.name] ?? emptyInput();
						const label = input.declaration.label || input.name;
						const oauth = input.declaration.kind === MCPInputKind.OAuthClientCredentials;
						const secret = input.declaration.kind === MCPInputKind.Secret;

						return (
							<section key={input.name} className="bg-base-100 space-y-3 rounded-xl p-3">
								<div>
									<h2 className="text-sm font-medium">
										{label}
										{input.declaration.required ? ' required' : ''}
									</h2>
									<p className="text-base-content/60 mt-1 text-xs">{inputKindLabel(input.declaration.kind)}</p>
									{input.declaration.description ? (
										<p className="text-base-content/70 mt-1 text-xs">{input.declaration.description}</p>
									) : null}
								</div>
								{oauth ? (
									<>
										<ModalField label="Client ID" htmlFor={`mcp-client-${input.name}`}>
											<input
												id={`mcp-client-${input.name}`}
												className="input w-full rounded-xl"
												value={row.clientID}
												disabled={saving}
												autoComplete="off"
												onChange={event => {
													update(input.name, { clientID: event.currentTarget.value });
												}}
											/>
										</ModalField>
										<ModalField label="Client secret" htmlFor={`mcp-secret-${input.name}`}>
											<input
												id={`mcp-secret-${input.name}`}
												type="password"
												className="input w-full rounded-xl"
												value={row.clientSecret}
												disabled={saving}
												autoComplete="new-password"
												onChange={event => {
													update(input.name, { clientSecret: event.currentTarget.value });
												}}
											/>
										</ModalField>
									</>
								) : (
									<ModalField label={secret ? 'Secret value' : 'Value'} htmlFor={`mcp-value-${input.name}`}>
										<input
											id={`mcp-value-${input.name}`}
											type={secret ? 'password' : 'text'}
											className="input w-full rounded-xl"
											value={row.value}
											disabled={saving}
											autoComplete={secret ? 'new-password' : 'off'}
											placeholder={input.declaration.placeholder || input.declaration.default}
											onChange={event => {
												update(input.name, { value: event.currentTarget.value });
											}}
										/>
									</ModalField>
								)}
								{input.secretConfigured || input.boundValue !== undefined ? (
									<p className="text-base-content/60 text-xs">Configured. Leave blank to keep the saved value.</p>
								) : null}
								{input.declaration.note ? (
									<p className="text-base-content/60 text-xs">{input.declaration.note}</p>
								) : null}
							</section>
						);
					})}
					{setup.inputs.length === 0 ? (
						<p className="text-base-content/60 text-sm">This MCP server declares no installation inputs.</p>
					) : null}
					{setup.builtIn ? (
						<label className="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								className="checkbox checkbox-sm"
								checked={reset}
								disabled={saving}
								onChange={event => {
									setReset(event.currentTarget.checked);
								}}
							/>
							Reset saved values that are not supplied here
						</label>
					) : null}
				</ModalBodyLayout>
				<ModalActions>
					<button
						type="button"
						className="btn bg-base-300 rounded-xl"
						disabled={saving}
						onClick={() => {
							requestClose();
						}}
					>
						Cancel
					</button>
					<button type="submit" className="btn btn-primary rounded-xl" disabled={saving}>
						{saving ? 'Saving...' : 'Save MCP setup'}
					</button>
				</ModalActions>
			</form>
		</ModalPanelLayout>
	);
}

function MCPInstallationSetupContent({
	artifact,
	displayName,
	onClose,
	onSubmit,
	onSaved,
}: Omit<MCPInstallationSetupModalProps, 'isOpen' | 'artifact'> & { artifact: ArtifactRef }) {
	const { rootID, artifactID } = artifact;
	const load = useCallback(
		async (signal: AbortSignal) => {
			const setup = await mcpManagementAPI.getMCPServerSetup({ rootID, artifactID });
			throwIfAborted(signal);
			return setup;
		},
		[artifactID, rootID]
	);
	const { data, error, isLoading, isRefreshing, reloadOrThrow } = useAsyncResource(load, {
		initialData: null as MCPServerSetupView | null,
	});

	if (data) {
		return <MCPInstallationForm key={data.settingsRevision} setup={data} onSubmit={onSubmit} onSaved={onSaved} />;
	}

	return (
		<ModalPanelLayout width="compact">
			<ModalHeader title={`Configure ${displayName}`} onClose={onClose} />
			<ModalBodyLayout>
				{error ? (
					<ManagementResourceError
						title="MCP setup could not be loaded"
						error={error}
						isRetrying={isRefreshing}
						onRetry={reloadOrThrow}
					/>
				) : isLoading ? (
					<Loader text="Loading MCP installation inputs..." />
				) : null}
			</ModalBodyLayout>
		</ModalPanelLayout>
	);
}

export function MCPInstallationSetupModal(props: MCPInstallationSetupModalProps) {
	if (!props.isOpen) {
		return null;
	}

	return (
		<ModalDialogLayout isOpen onClose={props.onClose} blockCancel>
			{props.artifact ? (
				<MCPInstallationSetupContent
					key={`${props.artifact.rootID}:${props.artifact.artifactID}`}
					artifact={props.artifact}
					displayName={props.displayName}
					onClose={props.onClose}
					onSubmit={props.onSubmit}
					onSaved={props.onSaved}
				/>
			) : (
				<ModalPanelLayout width="compact">
					<ModalHeader title={`Configure ${props.displayName}`} onClose={props.onClose} />
					<ModalBodyLayout>
						<p className="text-warning text-sm">
							This dependency does not currently resolve to an MCP server. Repair the dependency before configuring it.
						</p>
					</ModalBodyLayout>
					<ModalActions>
						<button type="button" className="btn bg-base-300 rounded-xl" onClick={props.onClose}>
							Close
						</button>
					</ModalActions>
				</ModalPanelLayout>
			)}
		</ModalDialogLayout>
	);
}
