package workflowruntime

import (
	"fmt"
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowResources(
	document workflowv1.WorkflowDocument,
) ([]workflowsessionRuntime.WorkflowResourceDefinition, error) {
	if len(document.Resources) == 0 {
		return nil, nil
	}

	names := make([]string, 0, len(document.Resources))
	for name := range document.Resources {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make(
		[]workflowsessionRuntime.WorkflowResourceDefinition,
		0,
		len(names),
	)
	for _, name := range names {
		source := document.Resources[name]
		value := workflowsessionRuntime.WorkflowResourceDefinition{
			Name:  name,
			Keyed: source.Keyed,
		}
		if source.Concurrency != nil {
			value.Concurrency = *source.Concurrency
		}
		if source.Rate != nil {
			per, err := workflowsessionRuntime.ParseWorkflowDuration(
				source.Rate.Per,
			)
			if err != nil {
				return nil, fmt.Errorf(
					"workflow resource %q rate: %w",
					name,
					err,
				)
			}
			rate := &workflowsessionRuntime.WorkflowResourceRate{
				Units: source.Rate.Units,
				Per:   per,
			}
			if source.Rate.Burst != nil {
				rate.Burst = *source.Rate.Burst
			}
			value.Rate = rate
		}
		output = append(output, value)
	}
	return output, nil
}

func compileWorkflowResourceClaims(
	values []workflowv1.Claim,
) ([]workflowsessionRuntime.WorkflowResourceClaim, error) {
	if len(values) == 0 {
		return nil, nil
	}

	output := make(
		[]workflowsessionRuntime.WorkflowResourceClaim,
		0,
		len(values),
	)
	seen := make(map[string]struct{}, len(values))
	for _, source := range values {
		if _, duplicate := seen[source.Resource]; duplicate {
			return nil, fmt.Errorf(
				"workflow resource claim %q is duplicated",
				source.Resource,
			)
		}
		seen[source.Resource] = struct{}{}

		claim := workflowsessionRuntime.WorkflowResourceClaim{
			Resource: source.Resource,
			Units:    1,
		}
		if source.Units != nil {
			claim.Units = *source.Units
		}
		if len(source.Key) != 0 {
			key, err := compileWorkflowValue(source.Key)
			if err != nil {
				return nil, err
			}
			claim.Key = &key
		}
		output = append(output, claim)
	}
	return output, nil
}
