package workflowsession

import (
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type TextDispatchInsert string

const (
	TextDispatchInsertInstructions TextDispatchInsert = "instructions"
	TextDispatchInsertUserMessage  TextDispatchInsert = "user-message"
)

// ToolDispatchPlan is retained only for captured direct-domain Tool binding
// facts, such as MCP discovery. It is not a model provider dispatch plan.
type ToolDispatchPlan struct {
	Call                  ToolCall                `json:"call"`
	ProviderManaged       bool                    `json:"providerManaged,omitempty"`
	ProviderConfiguration jsonutil.CanonicalValue `json:"providerConfiguration,omitempty"`
	Choice                jsonutil.CanonicalValue `json:"choice,omitempty"`
}

type ServiceDispatchPlan struct {
	ID             string                  `json:"id"`
	BindingVersion string                  `json:"bindingVersion"`
	Input          jsonutil.CanonicalValue `json:"input"`
	Context        jsonutil.CanonicalValue `json:"context,omitempty"`
	Ports          []PortPlan              `json:"ports,omitempty"`
	PortInputs     []PortInput             `json:"portInputs,omitempty"`
	Effect         EffectContract          `json:"effect"`
}

type ActivityDispatchPlan struct {
	ID             string                  `json:"id"`
	BindingVersion string                  `json:"bindingVersion"`
	Input          jsonutil.CanonicalValue `json:"input"`
	Context        jsonutil.CanonicalValue `json:"context,omitempty"`
	Ports          []PortPlan              `json:"ports,omitempty"`
	PortInputs     []PortInput             `json:"portInputs,omitempty"`
	Effect         EffectContract          `json:"effect"`
}

func (p ToolDispatchPlan) Validate() error {
	if err := p.Call.Validate(); err != nil {
		return err
	}
	provider := p.Call.Binding.Kind == basesession.ToolBindingKindProvider
	if provider != p.ProviderManaged {
		return errors.New("tool dispatch plan provider ownership differs from its binding")
	}
	if len(p.ProviderConfiguration) != 0 && !p.ProviderConfiguration.Valid() {
		return errors.New("tool dispatch plan provider configuration is invalid")
	}
	if len(p.Choice) != 0 && !p.Choice.Valid() {
		return errors.New("tool dispatch plan choice is invalid")
	}
	return nil
}

func (p ServiceDispatchPlan) Validate() error {
	return validateDirectDispatchPlan(
		p.ID, p.BindingVersion, p.Input, p.Context, p.Ports, p.PortInputs, p.Effect,
	)
}

func (p ActivityDispatchPlan) Validate() error {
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

func validateDispatchTools(values []ToolDispatchPlan) error {
	for _, value := range values {
		if err := value.Validate(); err != nil {
			return err
		}
	}
	return nil
}
