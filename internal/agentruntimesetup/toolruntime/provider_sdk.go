package toolruntime

import (
	"bytes"
	"errors"
	"fmt"

	inferenceSpec "github.com/flexigpt/inference-go/spec"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
)

const (
	providerToolConfigurationUnsupportedMessage = "provider sdk tool does not accept user arguments"
	providerToolConfigurationInvalidMessage     = "provider sdk tool user arguments are invalid"
)

func providerToolUserArgumentSchema(
	resolved toolAPI.ResolvedToolView,
) (jsonutil.CanonicalValue, error) {
	if resolved.Tool.UserArgSchema == nil ||
		len(bytes.TrimSpace(*resolved.Tool.UserArgSchema)) == 0 {
		return nil, nil
	}
	return jsonutil.CanonicalValueFrom(*resolved.Tool.UserArgSchema)
}

func applyProviderToolConfiguration(
	choice *inferenceSpec.ToolChoice,
	schema jsonutil.CanonicalValue,
	configuration jsonutil.CanonicalValue,
) error {
	if len(configuration) == 0 {
		return nil
	}
	if choice == nil || len(schema) == 0 {
		return errors.New(providerToolConfigurationUnsupportedMessage)
	}

	switch choice.Type {
	case inferenceSpec.ToolTypeWebSearch:
		value, err := jsonutil.DecodeCanonicalValue[inferenceSpec.WebSearchToolChoiceItem](configuration)
		if err != nil {
			return fmt.Errorf(
				"%s: %w",
				providerToolConfigurationInvalidMessage,
				err,
			)
		}
		choice.WebSearchArguments = &value
		return nil

	case inferenceSpec.ToolTypeFunction,
		inferenceSpec.ToolTypeCustom:
		return fmt.Errorf(
			"%s for tool type %q",
			providerToolConfigurationUnsupportedMessage,
			choice.Type,
		)

	default:
		return fmt.Errorf(
			"%s for tool type %q",
			providerToolConfigurationUnsupportedMessage,
			choice.Type,
		)
	}
}

// ProviderManagedToolChoiceToInference converts the durable provider Tool
// choice into the provider request representation. It is used only by setup.
func ProviderManagedToolChoiceToInference(
	value workflowsessionRuntime.ProviderManagedToolChoice,
) (inferenceSpec.ToolChoice, error) {
	if err := value.Validate(); err != nil {
		return inferenceSpec.ToolChoice{}, err
	}

	arguments, err := jsonutil.DecodeCanonicalValue[map[string]any](
		value.InputSchema,
	)
	if err != nil {
		return inferenceSpec.ToolChoice{}, err
	}

	choice := inferenceSpec.ToolChoice{
		Type:        inferenceSpec.ToolType(value.Type),
		ID:          value.Call.ChoiceID,
		Name:        value.Call.Name,
		Description: value.Call.Description,
		Arguments:   arguments,
	}
	if err := applyProviderToolConfiguration(
		&choice,
		value.UserArgumentSchema,
		value.Configuration,
	); err != nil {
		return inferenceSpec.ToolChoice{}, err
	}
	return choice, nil
}
