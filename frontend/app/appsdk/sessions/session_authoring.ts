// appsdk/sessions/session_authoring.ts

import type {
	SessionConfiguration,
	SessionInvocationDefaultField,
	SessionInvocationDefaultsOverride,
} from '@/appsdk/sessions/base';

/** Fields whose authored Session values can be explicitly replaced by an editor. */
export enum SessionConfigurationEditField {
	Agent = 'agent',
	Workspace = 'workspace',
	Model = 'model',
	ModelOverrides = 'modelOverrides',
	Instructions = 'instructions',
	Tools = 'tools',
	Skills = 'skills',
	ActiveSkills = 'activeSkills',
	MCP = 'mcp',
	History = 'history',
	Metadata = 'metadata',
}

/**
 * Only changedFields are copied from value.
 * An omitted value for a changed field removes that authored field.
 * All other original fields remain unchanged.
 */
export interface SessionConfigurationEdit {
	readonly changedFields: readonly SessionConfigurationEditField[];
	readonly value: SessionConfiguration;
}

/**
 * Native destination edit.
 *
 * A changed field includes its corresponding clear marker and collection policy.
 * Unchanged fields retain their original values, clear markers, and policies.
 */
export interface DestinationConfigurationEdit {
	readonly changedFields: readonly SessionInvocationDefaultField[];
	readonly value: SessionInvocationDefaultsOverride;
}

/** Explains intent that a common editor cannot represent directly. */
export interface ConfigurationEditorDiagnostic {
	readonly code: string;
	readonly message: string;
	readonly field?: SessionInvocationDefaultField;
}

/**
 * display is only a control projection and must not be submitted as a
 * replacement for original.
 *
 * original is retained so untouched native intent can survive editing.
 */
export interface DestinationConfigurationEditorProjection {
	readonly original: SessionInvocationDefaultsOverride;
	readonly display: SessionConfiguration;
	readonly unrepresentedFields: readonly SessionInvocationDefaultField[];
	readonly diagnostics: readonly ConfigurationEditorDiagnostic[];
}
