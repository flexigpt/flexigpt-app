package workflowsession

import (
	"errors"
	"slices"
	"strings"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
)

type WorkflowAttachmentCardinality string

const (
	WorkflowAttachmentCardinalityOne  WorkflowAttachmentCardinality = "one"
	WorkflowAttachmentCardinalityMany WorkflowAttachmentCardinality = "many"
)

type WorkflowAttachmentInteraction string

const (
	WorkflowAttachmentInteractionWorkflowData WorkflowAttachmentInteraction = "workflowData"
)

type WorkflowAttachmentDestination struct {
	Key         string                        `json:"key"`
	DisplayName string                        `json:"displayName"`
	Description string                        `json:"description,omitempty"`
	Cardinality WorkflowAttachmentCardinality `json:"cardinality"`
	Modes       []string                      `json:"modes"`
	Interaction WorkflowAttachmentInteraction `json:"interaction"`
}

type WorkflowAttachmentInput struct {
	Destination string                               `json:"destination"`
	Attachments []attachmentRuntime.AttachmentHandle `json:"attachments"`
}

func (v WorkflowAttachmentDestination) Validate() error {
	if err := validateID("workflow attachment destination", v.Key); err != nil {
		return err
	}
	if strings.TrimSpace(v.DisplayName) == "" {
		return errors.New("workflow attachment destination display name is required")
	}
	switch v.Cardinality {
	case WorkflowAttachmentCardinalityOne,
		WorkflowAttachmentCardinalityMany:
	default:
		return errors.New("workflow attachment destination cardinality is invalid")
	}
	if len(v.Modes) == 0 {
		return errors.New("workflow attachment destination has no modes")
	}
	seen := make(map[string]struct{}, len(v.Modes))
	for _, mode := range v.Modes {
		switch mode {
		case "text", "image", "file":
		default:
			return errors.New("workflow attachment destination mode is invalid")
		}
		if _, duplicate := seen[mode]; duplicate {
			return errors.New("workflow attachment destination mode is duplicated")
		}
		seen[mode] = struct{}{}
	}
	switch v.Interaction {
	case WorkflowAttachmentInteractionWorkflowData:
	default:
		return errors.New("workflow attachment destination interaction is invalid")
	}
	return nil
}

func (v WorkflowAttachmentInput) Validate() error {
	if err := validateID("workflow attachment input destination", v.Destination); err != nil {
		return err
	}
	for _, handle := range v.Attachments {
		if err := handle.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func cloneWorkflowAttachmentInputs(
	values []WorkflowAttachmentInput,
) []WorkflowAttachmentInput {
	if len(values) == 0 {
		return nil
	}
	output := make([]WorkflowAttachmentInput, len(values))
	for index := range values {
		output[index].Destination = values[index].Destination
		output[index].Attachments = append(
			[]attachmentRuntime.AttachmentHandle(nil),
			values[index].Attachments...,
		)
	}
	return output
}

func validateWorkflowAttachmentInputs(
	destinations []WorkflowAttachmentDestination,
	inputs []WorkflowAttachmentInput,
) error {
	if len(inputs) == 0 {
		return nil
	}

	byKey := make(map[string]WorkflowAttachmentDestination, len(destinations))
	for _, destination := range destinations {
		if err := destination.Validate(); err != nil {
			return err
		}
		if _, duplicate := byKey[destination.Key]; duplicate {
			return errors.New("workflow attachment destination is duplicated")
		}
		byKey[destination.Key] = destination
	}

	seen := make(map[string]struct{}, len(inputs))
	for _, input := range inputs {
		if err := input.Validate(); err != nil {
			return err
		}
		if _, duplicate := seen[input.Destination]; duplicate {
			return errors.New("workflow attachment input destination is duplicated")
		}
		seen[input.Destination] = struct{}{}

		destination, found := byKey[input.Destination]
		if !found {
			return errors.New("workflow attachment destination is unavailable")
		}
		if destination.Cardinality == WorkflowAttachmentCardinalityOne &&
			len(input.Attachments) > 1 {
			return errors.New("workflow attachment destination accepts one attachment")
		}
		for _, handle := range input.Attachments {
			if !workflowAttachmentModeAllowed(destination, handle) {
				return errors.New("workflow attachment mode is not accepted by its destination")
			}
		}
	}
	return nil
}

func workflowAttachmentModeAllowed(
	destination WorkflowAttachmentDestination,
	handle attachmentRuntime.AttachmentHandle,
) bool {
	return slices.Contains(destination.Modes, string(handle.Mode))
}
