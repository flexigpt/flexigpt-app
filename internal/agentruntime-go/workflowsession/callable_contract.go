package workflowsession

import (
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// WorkflowContextRequirement and WorkflowCallablePort are Workflow source
// contracts. They are not provider dispatch-plan types.
type WorkflowContextRequirement struct {
	Name   string                  `json:"name"`
	Schema jsonutil.CanonicalValue `json:"schema"`
}

type WorkflowCallablePort struct {
	Name      string                  `json:"name"`
	Direction WorkflowPortDirection   `json:"direction"`
	Schema    jsonutil.CanonicalValue `json:"schema"`
	Stream    bool                    `json:"stream,omitempty"`
}

func (p WorkflowContextRequirement) Validate() error {
	if err := validateID("workflow context name", p.Name); err != nil {
		return err
	}
	if len(p.Schema) == 0 || !p.Schema.Valid() {
		return errors.New("workflow context schema is invalid")
	}
	return nil
}

func (p WorkflowCallablePort) Validate() error {
	if err := validateID("workflow callable port name", p.Name); err != nil {
		return err
	}
	switch p.Direction {
	case WorkflowPortDirectionInput, WorkflowPortDirectionOutput:
	default:
		return errors.New("workflow callable port direction is invalid")
	}
	if len(p.Schema) == 0 || !p.Schema.Valid() {
		return errors.New("workflow callable port schema is invalid")
	}
	return nil
}

func workflowContextRequirement(
	values []WorkflowContextRequirement,
	name string,
) (WorkflowContextRequirement, bool) {
	for _, value := range values {
		if value.Name == name {
			return value, true
		}
	}
	return WorkflowContextRequirement{}, false
}

func workflowCallablePort(
	values []WorkflowCallablePort,
	name string,
) (WorkflowCallablePort, bool) {
	for _, value := range values {
		if value.Name == name {
			return value, true
		}
	}
	return WorkflowCallablePort{}, false
}
