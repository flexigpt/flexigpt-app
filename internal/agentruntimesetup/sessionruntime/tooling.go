package sessionruntime

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"

	inferenceSpec "github.com/flexigpt/inference-go/spec"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	toolv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool/contract/v1"
)

func (c *coordinator) prepareTools(
	ctx context.Context,
	contributions []toolContribution,
	summary *basesession.OperationResolutionSummary,
) ([]inferenceSpec.ToolChoice, preparedBindings, error) {
	choices := make(
		[]inferenceSpec.ToolChoice,
		0,
		len(contributions),
	)
	bindings := preparedBindings{
		byChoice: make(
			map[string]basesession.ToolCallProposal,
			len(contributions),
		),
		byName: make(
			map[string]basesession.ToolCallProposal,
			len(contributions),
		),
	}

	for _, contribution := range contributions {
		if contribution.target == nil {
			continue
		}

		resolved, err := c.tools.ResolveToolTarget(
			ctx,
			*contribution.target,
		)
		if err != nil {
			item := contribution.item
			item.State = basesession.ResolutionStateUnavailable
			item.Reason = err.Error()
			summary.Tools = append(summary.Tools, item)

			severity := basesession.DiagnosticSeverityWarning
			if contribution.required {
				severity = basesession.DiagnosticSeverityError
			}
			summary.Diagnostics = append(
				summary.Diagnostics,
				basesession.ResolutionDiagnostic{
					Severity: severity,
					Code:     "tool_unavailable",
					Message:  err.Error(),
					Key:      contribution.key,
				},
			)
			if contribution.required {
				return nil, preparedBindings{}, operationPreparationError(
					"agent_required_tool_unavailable",
					err.Error(),
					*summary,
					err,
				)
			}
			continue
		}

		used := toolResolvedArtifact(resolved)
		if contribution.selection != nil {
			selected := contribution.selection.Artifact
			if err := requireSelectionPin(selected, used); err != nil {
				item := contribution.item
				item.State = basesession.ResolutionStateStale
				item.Selected = &selected
				item.Used = used
				item.Reason = err.Error()
				summary.Tools = append(summary.Tools, item)

				return nil, preparedBindings{}, operationPreparationError(
					"tool_selection_stale",
					err.Error(),
					*summary,
					err,
				)
			}
		}

		choice, proposal, err := toolChoiceAndBinding(
			resolved,
			*contribution.target,
			contribution,
		)
		if err != nil {
			return nil, preparedBindings{}, operationPreparationError(
				"tool_preparation_failed",
				err.Error(),
				*summary,
				err,
			)
		}

		if _, duplicate := bindings.byChoice[choice.ID]; duplicate {
			return nil, preparedBindings{}, operationPreparationError(
				"tool_choice_collision",
				"effective Tool choices have a duplicate choice ID",
				*summary,
				nil,
			)
		}
		if _, duplicate := bindings.byName[choice.Name]; duplicate {
			return nil, preparedBindings{}, operationPreparationError(
				"tool_name_collision",
				"effective Tool choices have a duplicate provider name",
				*summary,
				nil,
			)
		}

		choices = append(choices, choice)
		bindings.byChoice[choice.ID] = proposal
		bindings.byName[choice.Name] = proposal

		item := contribution.item
		item.State = basesession.ResolutionStateIncluded
		item.Used = used
		summary.Tools = append(summary.Tools, item)
	}

	return choices, bindings, nil
}

func prepareCapturedToolChoices(
	captured *basesession.CapturedInvocation,
) ([]inferenceSpec.ToolChoice, preparedBindings, error) {
	choices := make([]inferenceSpec.ToolChoice, 0)
	bindings := preparedBindings{
		byChoice: map[string]basesession.ToolCallProposal{},
		byName:   map[string]basesession.ToolCallProposal{},
	}
	if captured == nil {
		return choices, bindings, nil
	}
	if err := captured.Validate(); err != nil {
		return nil, preparedBindings{}, err
	}

	choices = make(
		[]inferenceSpec.ToolChoice,
		0,
		len(captured.ToolChoices),
	)
	for index := range captured.ToolChoices {
		value := captured.ToolChoices[index]
		var choice inferenceSpec.ToolChoice
		if err := jsonutil.DecodeCanonicalInto(value.Choice, &choice); err != nil {
			return nil, preparedBindings{}, fmt.Errorf(
				"decode captured provider Tool choice %d: %w",
				index,
				err,
			)
		}

		proposal := value.Proposal
		proposal.ChoiceID = choice.ID
		proposal.Name = choice.Name
		proposal.Type = choice.Type
		if _, duplicate := bindings.byChoice[choice.ID]; duplicate {
			return nil, preparedBindings{}, errors.New(
				"captured provider Tool choice ID collision",
			)
		}
		if _, duplicate := bindings.byName[choice.Name]; duplicate {
			return nil, preparedBindings{}, errors.New(
				"captured provider Tool name collision",
			)
		}

		choices = append(choices, choice)
		bindings.byChoice[choice.ID] = proposal
		bindings.byName[choice.Name] = proposal
	}
	return choices, bindings, nil
}

func toolChoiceAndBinding(
	resolved toolAPI.ResolvedToolView,
	target composition.CapabilityTarget,
	contribution toolContribution,
) (
	inferenceSpec.ToolChoice,
	basesession.ToolCallProposal,
	error,
) {
	arguments, err := toolruntime.InputSchema(resolved.Tool.InputSchema)
	if err != nil {
		return inferenceSpec.ToolChoice{},
			basesession.ToolCallProposal{},
			err
	}

	choiceID := toolruntime.StableChoiceID(
		toolChoicePrefix,
		contribution.key,
	)
	choice := inferenceSpec.ToolChoice{
		ID:          choiceID,
		Name:        string(resolved.Tool.Name),
		Description: resolved.Tool.Description,
	}
	proposal := basesession.ToolCallProposal{
		Name:     choice.Name,
		ChoiceID: choice.ID,
		Required: true,
		DisplayName: firstNonEmpty(
			resolved.Tool.DisplayName,
			string(resolved.Tool.Name),
			"Tool",
		),
		Description: strings.TrimSpace(resolved.Tool.Description),
	}

	if contribution.autoExecute != nil {
		proposal.Automatic = *contribution.autoExecute
	}

	switch resolved.Tool.Implementation.Kind {
	case toolv1.ImplementationKindGo:
		binding, err := toolruntime.GoToolBindingForResolvedTool(
			resolved,
			target,
		)
		if err != nil {
			return inferenceSpec.ToolChoice{},
				basesession.ToolCallProposal{},
				err
		}
		choice.Type = inferenceSpec.ToolTypeFunction
		choice.Arguments = arguments
		proposal.Type = choice.Type
		proposal.Binding = binding
		return choice, proposal, nil

	case toolv1.ImplementationKindSDK:
		choice.Type = inferenceSpec.ToolType(
			resolved.Tool.Implementation.SDKToolType,
		)
		proposal.Type = choice.Type
		proposal.Required = false
		proposal.ProviderManaged = true
		proposal.Binding = basesession.ToolBinding{
			Kind: basesession.ToolBindingKindProvider,
		}

		switch resolved.Tool.Implementation.SDKToolType {
		case toolv1.SDKToolTypeWebSearch:
			var config inferenceSpec.WebSearchToolChoiceItem
			if contribution.selection != nil &&
				len(contribution.selection.UserArguments) != 0 {
				if err := jsonutil.DecodeCanonicalInto(
					contribution.selection.UserArguments,
					&config,
				); err != nil {
					return inferenceSpec.ToolChoice{},
						basesession.ToolCallProposal{},
						fmt.Errorf(
							"decode SDK webSearch configuration: %w",
							err,
						)
				}
			}
			choice.Type = inferenceSpec.ToolTypeWebSearch
			choice.WebSearchArguments = &config

		case toolv1.SDKToolTypeFunction,
			toolv1.SDKToolTypeCustom:
			choice.Arguments = arguments

		default:
			return inferenceSpec.ToolChoice{},
				basesession.ToolCallProposal{},
				fmt.Errorf(
					"unsupported SDK Tool type %q",
					resolved.Tool.Implementation.SDKToolType,
				)
		}

		return choice, proposal, nil

	default:
		return inferenceSpec.ToolChoice{},
			basesession.ToolCallProposal{},
			fmt.Errorf(
				"unsupported Tool implementation %q",
				resolved.Tool.Implementation.Kind,
			)
	}
}

func mergeToolBindings(
	leftChoices []inferenceSpec.ToolChoice,
	leftBindings preparedBindings,
	rightChoices []inferenceSpec.ToolChoice,
	rightBindings preparedBindings,
) ([]inferenceSpec.ToolChoice, preparedBindings, error) {
	choices := make(
		[]inferenceSpec.ToolChoice,
		0,
		len(leftChoices)+len(rightChoices),
	)
	choices = append(choices, leftChoices...)
	choices = append(choices, rightChoices...)
	bindings := preparedBindings{
		byChoice: make(map[string]basesession.ToolCallProposal),
		byName:   make(map[string]basesession.ToolCallProposal),
	}
	maps.Copy(bindings.byChoice, leftBindings.byChoice)
	maps.Copy(bindings.byName, leftBindings.byName)

	for choiceID, proposal := range rightBindings.byChoice {
		if _, duplicate := bindings.byChoice[choiceID]; duplicate {
			return nil, preparedBindings{}, errors.New(
				"provider Tool choice ID collision",
			)
		}
		bindings.byChoice[choiceID] = proposal
	}

	for name, proposal := range rightBindings.byName {
		if _, duplicate := bindings.byName[name]; duplicate {
			return nil, preparedBindings{}, errors.New(
				"provider Tool name collision",
			)
		}
		bindings.byName[name] = proposal
	}

	return choices, bindings, nil
}

func preparedToolProposals(
	value preparedBindings,
) []basesession.ToolCallProposal {
	seen := make(map[string]basesession.ToolCallProposal)
	for _, proposal := range value.byChoice {
		key := proposal.ChoiceID
		if key == "" {
			key = proposal.Name
		}
		seen[key] = proposal
	}

	output := make([]basesession.ToolCallProposal, 0, len(seen))
	for _, proposal := range seen {
		output = append(output, proposal)
	}
	slices.SortFunc(output, func(left, right basesession.ToolCallProposal) int {
		return strings.Compare(left.ChoiceID+left.Name, right.ChoiceID+right.Name)
	})
	return output
}

func cloneToolProposal(
	value basesession.ToolCallProposal,
) basesession.ToolCallProposal {
	output := value
	output.Arguments = value.Arguments.Clone()
	output.Binding.Data = value.Binding.Data.Clone()
	return output
}

func toolResolvedArtifact(
	value toolAPI.ResolvedToolView,
) *basesession.ResolvedArtifact {
	digest := ""
	if value.Tool.Artifact.ResolvedDefinition != nil {
		digest = string(*value.Tool.Artifact.ResolvedDefinition)
	}

	return &basesession.ResolvedArtifact{
		RootID:     string(value.Tool.Artifact.RootID),
		ArtifactID: string(value.Tool.Artifact.ID),
		Revision:   basesession.Revision(value.Tool.Artifact.Revision),
		Digest:     digest,
	}
}
