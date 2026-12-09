import type { CommandID } from '@/spec/session_base_core';

export enum UIWorkflowSessionViewLifecycle {
	Draft = 'draft',
	Ready = 'ready',
	Closing = 'closing',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
}

export enum UIWorkflowSessionPreferenceScope {
	Execution = 'execution',
	Session = 'session',
}

export enum UIWorkflowSessionAdmissionPhase {
	Preparing = 'preparing',
	Creating = 'creating',
	SavingPreferences = 'savingPreferences',
	Submitting = 'submitting',
	RetryRequired = 'retryRequired',
}

export interface UIWorkflowSessionPendingAdmission {
	commandID: CommandID;
	phase: UIWorkflowSessionAdmissionPhase;
	responseUnknown: boolean;
	preferencesSaved: boolean;
	message?: string;
}
