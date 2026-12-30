import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';

import type {
	DefaultModelSelection,
	ModelListItem,
	ModelProviderListItem,
	ModelProviderView,
	ModelView,
} from '@/appsdk/models/spec/model';
import {
	CacheControlKind,
	CacheControlTTL,
	OutputFormatKind,
	OutputVerbosity,
	ReasoningLevel,
	ReasoningSummaryStyle,
	ReasoningType,
} from '@/appsdk/models/spec/inference';
import {
	DefaultModelSource,
	ModelArtifactType,
	ModelAuthenticationMode,
	ModelClientToolOutputFormat,
	ModelLookupScope,
	ModelModalityIn,
	ModelModalityOut,
	ModelOutputTokenParameterName,
	ModelToolChoiceParameterStyle,
	ModelToolPolicyMode,
	ModelToolType,
} from '@/appsdk/models/spec/model';

import {
	arrayField,
	enumField,
	objectField,
	optionalEnumField,
	optionalEnumOrZeroField,
	projectWailsEnumSchema,
} from '@/apis/apiutils/enum_projection';
import { artifactFromWails } from '@/apis/apiutils/list_item_projection';
import { fromWails } from '@/apis/apiutils/transport';

const artifactNameReferenceEnumSchema = objectField({
	scope: optionalEnumField(ModelLookupScope),
});

const cacheControlEnumSchema = objectField({
	kind: optionalEnumField(CacheControlKind),
	ttl: optionalEnumField(CacheControlTTL),
});

const reasoningDefaultsEnumSchema = objectField({
	type: optionalEnumField(ReasoningType),
	level: optionalEnumOrZeroField(ReasoningLevel),
	summaryStyle: optionalEnumField(ReasoningSummaryStyle),
});

const outputFormatEnumSchema = objectField({
	kind: optionalEnumField(OutputFormatKind),
});

const outputDefaultsEnumSchema = objectField({
	verbosity: optionalEnumField(OutputVerbosity),
	format: outputFormatEnumSchema,
});

const defaultsEnumSchema = objectField({
	reasoning: reasoningDefaultsEnumSchema,
	cacheControl: cacheControlEnumSchema,
	output: outputDefaultsEnumSchema,
});

const reasoningCapabilitiesEnumSchema = objectField({
	supportedReasoningTypes: arrayField(enumField(ReasoningType)),
	supportedReasoningLevels: arrayField(enumField(ReasoningLevel)),
});

const outputCapabilitiesEnumSchema = objectField({
	supportedOutputFormats: arrayField(enumField(OutputFormatKind)),
});

const toolCapabilitiesEnumSchema = objectField({
	supportedToolTypes: arrayField(enumField(ModelToolType)),
	supportedToolPolicyModes: arrayField(enumField(ModelToolPolicyMode)),
	supportedClientToolOutputFormats: arrayField(enumField(ModelClientToolOutputFormat)),
});

const cacheControlCapabilitiesEnumSchema = objectField({
	supportedKinds: arrayField(enumField(CacheControlKind)),
	supportedTTLs: arrayField(enumField(CacheControlTTL)),
});

const cacheCapabilitiesEnumSchema = objectField({
	topLevel: cacheControlCapabilitiesEnumSchema,
	inputOutputContent: cacheControlCapabilitiesEnumSchema,
	reasoningContent: cacheControlCapabilitiesEnumSchema,
	toolChoice: cacheControlCapabilitiesEnumSchema,
	toolCall: cacheControlCapabilitiesEnumSchema,
	toolOutput: cacheControlCapabilitiesEnumSchema,
});

const parameterDialectEnumSchema = objectField({
	maxOutputTokensParamName: optionalEnumField(ModelOutputTokenParameterName),
	toolChoiceParamStyle: optionalEnumField(ModelToolChoiceParameterStyle),
});

const capabilitiesEnumSchema = objectField({
	modalitiesIn: arrayField(enumField(ModelModalityIn)),
	modalitiesOut: arrayField(enumField(ModelModalityOut)),
	reasoningCapabilities: reasoningCapabilitiesEnumSchema,
	outputCapabilities: outputCapabilitiesEnumSchema,
	toolCapabilities: toolCapabilitiesEnumSchema,
	cacheCapabilities: cacheCapabilitiesEnumSchema,
	paramDialect: parameterDialectEnumSchema,
});

const providerDocumentEnumSchema = objectField({
	type: enumField(ModelArtifactType),
	authentication: objectField({
		mode: enumField(ModelAuthenticationMode),
	}),
	defaultModel: artifactNameReferenceEnumSchema,
	defaults: defaultsEnumSchema,
	capabilities: capabilitiesEnumSchema,
});

const modelDocumentEnumSchema = objectField({
	type: enumField(ModelArtifactType),
	provider: artifactNameReferenceEnumSchema,
	defaults: defaultsEnumSchema,
	capabilities: capabilitiesEnumSchema,
});

const providerSettingsEnumSchema = objectField({
	defaults: defaultsEnumSchema,
	capabilities: capabilitiesEnumSchema,
	defaultModel: artifactNameReferenceEnumSchema,
});

const modelSettingsEnumSchema = objectField({
	defaults: defaultsEnumSchema,
	capabilities: capabilitiesEnumSchema,
});

const providerListItemEnumSchema = objectField({
	state: enumField(ArtifactState),
});

const modelListItemEnumSchema = objectField({
	state: enumField(ArtifactState),
	provider: artifactNameReferenceEnumSchema,
});

const defaultModelSelectionEnumSchema = objectField({
	source: enumField(DefaultModelSource),
});

const providerViewEnumSchema = objectField({
	document: providerDocumentEnumSchema,
	settings: providerSettingsEnumSchema,
	defaultModel: artifactNameReferenceEnumSchema,
});

const modelViewEnumSchema = objectField({
	document: modelDocumentEnumSchema,
	settings: modelSettingsEnumSchema,
});

export function modelProviderListItemFromWails(value: unknown, operation: string): ModelProviderListItem {
	projectWailsEnumSchema(value, providerListItemEnumSchema, operation);
	return fromWails<ModelProviderListItem>(value);
}

export function modelListItemFromWails(value: unknown, operation: string): ModelListItem {
	projectWailsEnumSchema(value, modelListItemEnumSchema, operation);
	return fromWails<ModelListItem>(value);
}

export function modelProviderViewFromWails(value: unknown, operation: string): ModelProviderView {
	projectWailsEnumSchema(value, providerViewEnumSchema, operation);

	const view = fromWails<ModelProviderView>(value);
	artifactFromWails(view.artifact, `${operation}.artifact`);
	return view;
}

export function modelViewFromWails(value: unknown, operation: string): ModelView {
	projectWailsEnumSchema(value, modelViewEnumSchema, operation);

	const view = fromWails<ModelView>(value);
	artifactFromWails(view.artifact, `${operation}.artifact`);
	return view;
}

export function defaultModelSelectionFromWails(value: unknown, operation: string): DefaultModelSelection {
	projectWailsEnumSchema(value, defaultModelSelectionEnumSchema, operation);
	return fromWails<DefaultModelSelection>(value);
}

export function managedArtifactResultFromWails<T extends { artifact: unknown }>(value: T, operation: string): T {
	artifactFromWails(value.artifact, `${operation}.artifact`);
	return value;
}
