package workflowruntime

import (
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowResultMedia(
	document workflowv1.WorkflowDocument,
) []workflowsessionRuntime.WorkflowResultMediaSource {
	if len(document.ResultMedia) == 0 {
		return nil
	}
	output := make(
		[]workflowsessionRuntime.WorkflowResultMediaSource,
		0,
		len(document.ResultMedia),
	)
	for _, source := range document.ResultMedia {
		output = append(output, workflowsessionRuntime.WorkflowResultMediaSource{
			StepID: source.Step,
		})
	}
	return output
}
