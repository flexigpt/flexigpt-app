import type {
	SessionV3ArtifactSelection,
	SessionV3CanonicalValue,
	SessionV3CommandMeta,
	SessionV3ExecutionID,
	SessionV3SessionID,
} from '@/spec/sessionv3';

/**
 * Transport command accepted by the setup-owned Workflow command service.
 *
 * Session Runtime V3 receives a prepared ProgramSnapshot. The frontend sends
 * only the selected Workflow and invocation input to the backend command
 * boundary.
 */
export interface WorkflowStartCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID?: SessionV3ExecutionID;
	workflow: SessionV3ArtifactSelection;
	input: SessionV3CanonicalValue;
}

/**
 * Registers the declared triggers for one selected Workflow in a Session.
 * Trigger registration is separate from direct Workflow execution.
 */
export interface WorkflowTriggerRegistrationCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	workflow: SessionV3ArtifactSelection;
}
