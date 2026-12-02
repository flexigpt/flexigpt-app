package workflowruntime

import (
	"fmt"
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowPorts(
	document workflowv1.WorkflowDocument,
) ([]workflowsessionRuntime.WorkflowPort, error) {
	names := make([]string, 0, len(document.Ports))
	for name := range document.Ports {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make([]workflowsessionRuntime.WorkflowPort, 0, len(names))
	for _, name := range names {
		value := document.Ports[name]
		port := workflowsessionRuntime.WorkflowPort{
			Name:    name,
			Channel: value.Channel,
			Access:  workflowsessionRuntime.WorkflowPortAccess(value.Access),
		}
		output = append(output, port)
	}
	return output, nil
}

func compileWorkflowPortBindings(
	values map[string]workflowv1.PortBinding,
) ([]workflowsessionRuntime.WorkflowPortBinding, error) {
	names := make([]string, 0, len(values))
	for name := range values {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make(
		[]workflowsessionRuntime.WorkflowPortBinding,
		0,
		len(names),
	)
	for _, name := range names {
		value := values[name]
		binding := workflowsessionRuntime.WorkflowPortBinding{
			Name:    name,
			Channel: value.Channel,
			Access:  workflowsessionRuntime.WorkflowPortAccess(value.Access),
		}
		output = append(output, binding)
	}
	return output, nil
}

func compileWorkflowContextRequirements(
	document workflowv1.WorkflowDocument,
	values map[string]workflowv1.Schema,
) ([]workflowsessionRuntime.WorkflowContextRequirement, error) {
	names := make([]string, 0, len(values))
	for name := range values {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make(
		[]workflowsessionRuntime.WorkflowContextRequirement,
		0,
		len(names),
	)
	for _, name := range names {
		schema, err := compileWorkflowSchema(document, values[name])
		if err != nil {
			return nil, fmt.Errorf(
				"workflow callable context %q: %w",
				name,
				err,
			)
		}
		value := workflowsessionRuntime.WorkflowContextRequirement{
			Name:   name,
			Schema: schema,
		}
		output = append(output, value)
	}
	return output, nil
}

func compileWorkflowCallablePorts(
	document workflowv1.WorkflowDocument,
	values map[string]workflowv1.CallablePort,
) ([]workflowsessionRuntime.WorkflowCallablePort, error) {
	names := make([]string, 0, len(values))
	for name := range values {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make(
		[]workflowsessionRuntime.WorkflowCallablePort,
		0,
		len(names),
	)
	for _, name := range names {
		source := values[name]
		schema, err := compileWorkflowSchema(document, source.Schema)
		if err != nil {
			return nil, fmt.Errorf(
				"workflow callable port %q: %w",
				name,
				err,
			)
		}
		value := workflowsessionRuntime.WorkflowCallablePort{
			Name:      name,
			Direction: workflowsessionRuntime.WorkflowPortDirection(source.Direction),
			Schema:    schema,
			Stream:    source.Stream,
		}
		output = append(output, value)
	}
	return output, nil
}

func compileWorkflowOptionalExecutionBudget(
	input *workflowv1.Limits,
) (*workflowsessionRuntime.ExecutionBudget, error) {
	if input == nil {
		return nil, nil
	}
	value, err := compileWorkflowExecutionBudget(*input)
	if err != nil {
		return nil, err
	}
	return &value, nil
}
