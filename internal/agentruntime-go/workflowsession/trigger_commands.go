package workflowsession

import (
	"context"
)

// RemoveTriggerRegistration prevents future trigger delivery. Historical
// occurrences and Executions continue to refer to the retained registration.
func (r *Runtime) RemoveTriggerRegistration(
	ctx context.Context,
	command RemoveTriggerRegistrationCommand,
) (*CommandReceipt, error) {
	if err := validateID(
		"trigger registration id",
		string(command.TriggerID),
	); err != nil {
		return nil, err
	}

	return r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			registration := mutableTriggerRegistration(
				session,
				command.TriggerID,
			)
			if registration == nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "trigger registration is unavailable",
				}, nil
			}
			if registration.State == TriggerRegistrationStateRemoved {
				return &CommandReceipt{
					CommandID:       command.Meta.ID,
					Accepted:        true,
					SessionID:       session.ID,
					SessionRevision: workflowSessionRevision(session),
					TriggerIDs:      []TriggerID{registration.ID},
				}, nil
			}

			r.cancelTriggerLocked(session.ID, registration.ID)
			registration.State = TriggerRegistrationStateRemoved
			registration.Revision++
			registration.UpdatedAt = r.now()
			r.touchSessionLocked(session)

			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				SessionID:       session.ID,
				SessionRevision: workflowSessionRevision(session),
				TriggerIDs:      []TriggerID{registration.ID},
			}, nil
		},
	)
}
