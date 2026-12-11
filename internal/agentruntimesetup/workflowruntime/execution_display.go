package workflowruntime

import (
	"strings"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func workflowExecutionDisplayFromProgram(
	option WorkflowCatalogOption,
	program workflowsessionRuntime.WorkflowProgram,
) *workflowsessionRuntime.WorkflowExecutionDisplay {
	output := &workflowsessionRuntime.WorkflowExecutionDisplay{
		WorkflowName:        option.DisplayName,
		WorkflowDescription: option.Description,
		Destinations:        []workflowsessionRuntime.WorkflowDestinationDisplay{},
	}
	seen := make(map[string]struct{})

	_ = workflowsessionRuntime.WalkWorkflowBlock(
		&program.Root,
		workflowsessionRuntime.WorkflowTreeVisitor{
			OnStep: func(node workflowsessionRuntime.WorkflowStepNode) error {
				if node.Step.Call == nil ||
					node.Step.Call.DeclarationPath == "" {
					return nil
				}
				if _, duplicate := seen[node.Step.Call.DeclarationPath]; duplicate {
					return nil
				}
				seen[node.Step.Call.DeclarationPath] = struct{}{}

				targetName := ""
				if node.Step.Call.Target.Kind == workflowsessionRuntime.WorkflowValueLiteral {
					targetName, _ = jsonutil.DecodeCanonicalValue[string](
						node.Step.Call.Target.Literal,
					)
				}
				target, found := program.Targets[targetName]
				if !found {
					return nil
				}

				kind := workflowParticipantKindForTarget(target.Kind)
				displayName := workflowParticipantDisplayName(targetName, kind)
				if strings.HasPrefix(targetName, "destination-target-") {
					displayName = workflowParticipantDisplayName("", kind)
				}
				output.Destinations = append(
					output.Destinations,
					workflowsessionRuntime.WorkflowDestinationDisplay{
						Destination: workflowsessionRuntime.WorkflowDestinationRef{
							Kind:     workflowsessionRuntime.WorkflowDestinationKindCall,
							CallPath: node.Step.Call.DeclarationPath,
						},
						DisplayName: displayName,
						TargetKind:  target.Kind,
					},
				)
				return nil
			},
		},
	)
	return output
}
