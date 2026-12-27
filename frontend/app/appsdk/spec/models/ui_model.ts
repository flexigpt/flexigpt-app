import type { ArtifactDigest, ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { ModelParam } from '@/appsdk/spec/models/inference';
import type { ModelCapabilities, ModelRequestPatch } from '@/appsdk/spec/models/model';
import { ProviderSDKType } from '@/appsdk/spec/models/provider_sdk';

export enum UIModelSelectionSource {
	Application = 'application',
	Session = 'session',
}

export interface UIModelOption extends ModelParam {
	model?: ArtifactRef;
	provider?: ArtifactRef;

	modelArtifactRevision?: number;
	modelDefinitionDigest?: ArtifactDigest;
	logicalName: string;
	providerName: string;
	providerAdapter: string;
	providerSDKType: ProviderSDKType;
	providerDisplayName: string;
	modelDisplayName: string;

	includePreviousMessages: number | 'all';

	capabilities?: ModelCapabilities;

	/*
	 * Sparse, explicitly user-authored request preferences.
	 *
	 * The source/runtime ModelParam is display-only. It must never be diffed
	 * against this value to infer user intent.
	 */
	requestPatch?: ModelRequestPatch;
}

export const DefaultUIModelOption: UIModelOption = {
	name: '',
	stream: false,
	maxPromptLength: 2048,
	maxOutputLength: 1024,
	temperature: 0.1,
	systemPrompt: '',
	timeout: 300,

	logicalName: 'no-model',
	providerName: 'no-provider',
	providerAdapter: 'openai.responses',
	providerSDKType: ProviderSDKType.ProviderSDKTypeOpenAIResponses,
	providerDisplayName: 'No Provider',
	modelDisplayName: 'No Model Configured',
	includePreviousMessages: 'all',
};
