package workflowsession

import (
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type TextDispatchInsert string

const (
	TextDispatchInsertInstructions TextDispatchInsert = "instructions"
	TextDispatchInsertUserMessage  TextDispatchInsert = "user-message"
)

// ExternalDispatchPlan is common semantic evidence for registered Service and
// Activity dispatch. WorkItem.Type identifies which registry owns it.
type ExternalDispatchPlan struct {
	ID             string                  `json:"id"`
	BindingVersion string                  `json:"bindingVersion"`
	Input          jsonutil.CanonicalValue `json:"input"`
	Context        jsonutil.CanonicalValue `json:"context,omitempty"`
	Ports          []PortPlan              `json:"ports,omitempty"`
	PortInputs     []PortInput             `json:"portInputs,omitempty"`
	Effect         EffectContract          `json:"effect"`
}

func (p ExternalDispatchPlan) Validate() error {
	return validateDirectDispatchPlan(
		p.ID, p.BindingVersion, p.Input, p.Context, p.Ports, p.PortInputs, p.Effect,
	)
}

func validateDirectDispatchPlan(
	id string,
	version string,
	input jsonutil.CanonicalValue,
	contextValue jsonutil.CanonicalValue,
	ports []PortPlan,
	portInputs []PortInput,
	effect EffectContract,
) error {
	if err := validateID("direct dispatch id", id); err != nil {
		return err
	}
	if err := validateID("direct dispatch binding version", version); err != nil {
		return err
	}
	if !input.Valid() || !contextValue.Valid() {
		return errors.New("direct dispatch plan contains invalid canonical values")
	}
	if err := effect.Validate(); err != nil {
		return err
	}
	if err := validateUniquePortPlans(ports); err != nil {
		return err
	}
	return validateUniquePortInputs(portInputs)
}
