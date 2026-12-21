// appsdk/sessions/session_authoring_app_interface.ts

import type { SessionConfiguration, SessionInvocationDefaultsOverride } from '@/appsdk/sessions/base';
import type {
	DestinationConfigurationEdit,
	DestinationConfigurationEditorProjection,
	SessionConfigurationEdit,
} from '@/appsdk/sessions/session_authoring';

/**
 * Pure editing operations over existing authored contract values.
 *
 * These methods do not resolve capabilities, merge effective defaults,
 * validate execution permission, or perform backend I/O.
 *
 * Inputs are not mutated.
 */
export interface ISessionAuthoringAppAPI {
	applySessionEdit(original: SessionConfiguration, edit: SessionConfigurationEdit): SessionConfiguration;

	applyDestinationEdit(
		original: SessionInvocationDefaultsOverride,
		edit: DestinationConfigurationEdit
	): SessionInvocationDefaultsOverride;

	projectDestinationForEditor(original: SessionInvocationDefaultsOverride): DestinationConfigurationEditorProjection;
}
