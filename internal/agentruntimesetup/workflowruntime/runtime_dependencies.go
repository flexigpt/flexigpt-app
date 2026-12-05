package workflowruntime

import (
	"errors"
	"fmt"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

// ConfigureWorkflowSessionRuntime installs the typed Workflow interpreter and
// Workflow binder. Execution preparation is invoked by setup before Runtime
// receives a ProgramSnapshot.
//
// Base Turn admission and provider execution are supplied directly by
// BaseSession, not by this Workflow binder.
func ConfigureWorkflowSessionRuntime(
	dependencies workflowsessionRuntime.RuntimeDependencies,
	binder *Binder,
) (workflowsessionRuntime.RuntimeDependencies, error) {
	if binder == nil {
		return workflowsessionRuntime.RuntimeDependencies{}, errors.New(
			"workflow runtime v3 binder is required",
		)
	}

	interpreter, err := NewInterpreter()
	if err != nil {
		return workflowsessionRuntime.RuntimeDependencies{}, err
	}

	if len(dependencies.Interpreters) == 0 {
		dependencies.Interpreters = workflowsessionRuntime.NewBuiltinInterpreters()
	}
	for _, current := range dependencies.Interpreters {
		if current == nil {
			continue
		}
		if current.ID() == interpreter.ID() &&
			current.Version() == interpreter.Version() {
			return workflowsessionRuntime.RuntimeDependencies{}, fmt.Errorf(
				"workflow interpreter %q is already registered",
				workflowsessionRuntime.ProgramInterpreterKey(
					interpreter.ID(),
					interpreter.Version(),
				),
			)
		}
	}

	dependencies.Binder = binder
	dependencies.Interpreters = append(
		dependencies.Interpreters,
		interpreter,
	)
	return dependencies, nil
}
