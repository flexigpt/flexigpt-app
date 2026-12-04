package sessionruntime

import (
	"errors"
	"fmt"
	"strings"

	inferenceSpec "github.com/flexigpt/inference-go/spec"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func decodeCompletionOutputs(
	outputs []inferenceSpec.OutputUnion,
	bindings preparedBindings,
) (
	outputText string,
	outputThinking string,
	outputCalls []sessionRuntime.ToolCallProposal,
) {
	var text strings.Builder
	var thinking strings.Builder
	calls := make([]sessionRuntime.ToolCallProposal, 0)

	for _, output := range outputs {
		if output.OutputMessage != nil {
			for _, content := range output.OutputMessage.Contents {
				if content.Kind == inferenceSpec.ContentItemKindText &&
					content.TextItem != nil {
					text.WriteString(content.TextItem.Text)
				}
			}
		}
		if output.ReasoningMessage != nil {
			thinking.WriteString(
				strings.Join(output.ReasoningMessage.Thinking, ""),
			)
		}

		call := output.FunctionToolCall
		if call == nil {
			call = output.CustomToolCall
		}
		if call == nil {
			call = output.WebSearchToolCall
		}
		if call == nil {
			continue
		}

		arguments, argumentsErr := normalizedArguments(call.Arguments)
		if argumentsErr != nil {
			calls = append(calls, unresolvedCompletionToolCall(
				call,
				jsonutil.MustCanonicalValue(map[string]any{}),
				"provider Tool call arguments are invalid",
			))
			continue
		}

		proposal, found := bindings.byChoice[call.ChoiceID]
		if !found && call.ChoiceID == "" {
			proposal, found = bindings.byName[call.Name]
		}
		if !found {
			calls = append(calls, unresolvedCompletionToolCall(
				call,
				arguments,
				"provider Tool call cannot be matched to the immutable prepared bindings",
			))
			continue
		}
		if call.Name != "" && !strings.EqualFold(call.Name, proposal.Name) {
			calls = append(calls, unresolvedCompletionToolCall(
				call,
				arguments,
				fmt.Sprintf(
					"provider Tool call name: %s does not match the immutable prepared binding %s",
					call.Name,
					proposal.Name,
				),
			))
			continue
		}

		proposal = cloneToolProposal(proposal)
		proposal.ID = basesession.ToolCallID(firstNonEmpty(call.ID, call.CallID))
		proposal.ProviderCallID = firstNonEmpty(call.CallID, call.ID)
		proposal.Arguments = arguments
		calls = append(calls, proposal)
	}

	return text.String(), thinking.String(), calls
}

func unresolvedCompletionToolCall(
	call *inferenceSpec.ToolCall,
	arguments jsonutil.CanonicalValue,
	message string,
) sessionRuntime.ToolCallProposal {
	if len(arguments) == 0 {
		arguments = jsonutil.MustCanonicalValue(map[string]any{})
	}

	return sessionRuntime.ToolCallProposal{
		ID:             basesession.ToolCallID(firstNonEmpty(call.ID, call.CallID)),
		ProviderCallID: firstNonEmpty(call.CallID, call.ID),
		Name:           call.Name,
		ChoiceID:       call.ChoiceID,
		DisplayName:    "Unresolved Tool",
		Type:           call.Type,
		Arguments:      arguments.Clone(),
		Required:       true,
		Binding: sessionRuntime.ToolBinding{
			Kind: basesession.ToolBindingKindUnresolved,
		},
		Error: message,
	}
}

func normalizedArguments(value string) (jsonutil.CanonicalValue, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return jsonutil.MustCanonicalValue(map[string]any{}), nil
	}
	canonical, err := jsonutil.CanonicalValueFrom([]byte(value))
	if err != nil {
		return nil, errors.New("provider Tool arguments are not valid JSON")
	}
	return canonical, nil
}

func hasUsableProtocolOutput(outputs []inferenceSpec.OutputUnion) bool {
	for _, output := range outputs {
		if output.OutputMessage != nil ||
			output.ReasoningMessage != nil ||
			output.FunctionToolCall != nil ||
			output.CustomToolCall != nil ||
			output.WebSearchToolCall != nil {
			return true
		}
	}
	return false
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}
