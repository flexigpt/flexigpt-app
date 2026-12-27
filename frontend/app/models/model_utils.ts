import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { ModelProviderView } from '@/appsdk/spec/models/model';
import { ArtifactState } from '@/appsdk/spec/artifacts/artifact';
import { ModelAuthenticationMode, ModelLookupScope } from '@/appsdk/spec/models/model';

import type {
	ModelManagementItem,
	ModelProviderManagementItem,
} from '@/managementsdk/spec/models/model_management_interface';

export enum ModelModalMode {
	Add = 'add',
	Edit = 'edit',
	View = 'view',
}

export enum ModelProviderModalMode {
	Add = 'add',
	Edit = 'edit',
	View = 'view',
}

export enum ProviderCredentialAction {
	Unchanged = 'unchanged',
	Set = 'set',
	Clear = 'clear',
}

export function modelRefEqual(left: ArtifactRef | undefined, right: ArtifactRef | undefined): boolean {
	return left?.rootID === right?.rootID && left?.artifactID === right?.artifactID;
}

function providerDefaultModelReference(provider: ModelProviderManagementItem): ModelProviderView['defaultModel'] {
	return provider.view.defaultModel ?? provider.view.settings.defaultModel ?? provider.view.document.defaultModel;
}

export function isProviderDefaultModel(provider: ModelProviderManagementItem, model: ModelManagementItem): boolean {
	const reference = providerDefaultModelReference(provider);

	if (!reference || reference.name !== model.view.document.name) {
		return false;
	}

	if (reference.scope === ModelLookupScope.Builtin) {
		return model.list.builtIn;
	}

	return !model.list.builtIn && model.list.ref.rootID === provider.list.ref.rootID;
}

/**
 * Retained for page consumers that need a local runnable-state check.
 */
export function isModelProviderRunnable(provider: ModelProviderManagementItem): boolean {
	if (provider.list.state !== ArtifactState.Available || !provider.list.enabled) {
		return false;
	}

	const authentication = provider.view.document.authentication?.mode ?? ModelAuthenticationMode.APIKeyHeader;
	return authentication === ModelAuthenticationMode.None || provider.apiKey.configured;
}

export function isModelRunnable(model: ModelManagementItem): boolean {
	return (
		model.list.state === ArtifactState.Available &&
		model.list.enabled &&
		model.provider !== undefined &&
		isModelProviderRunnable(model.provider)
	);
}
