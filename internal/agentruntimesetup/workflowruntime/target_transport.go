package workflowruntime

import (
	"fmt"
	"slices"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
)

func validatePreparedTargetTransport(
	inventory workflowAPI.Inventory,
	program *workflowsessionRuntime.WorkflowProgram,
	transports map[string]WorkflowInvocationTargetCapabilities,
) error {
	if program == nil {
		return fmt.Errorf("%w: workflow program is unavailable", ErrBindingUnavailable)
	}

	portUses := make(map[string][]workflowAPI.PortUse)
	for _, use := range inventory.PortUses {
		if use.Kind != workflowAPI.PortUseKindCall {
			continue
		}
		portUses[use.CallPath] = append(portUses[use.CallPath], use)
	}
	contextUses := make(map[string][]workflowAPI.ContextUse)
	for _, use := range inventory.ContextUses {
		contextUses[use.CallPath] = append(contextUses[use.CallPath], use)
	}

	for _, call := range inventory.Calls {
		lowered := workflowCallAtDeclarationPath(
			&program.Root,
			call.Path,
		)
		if lowered == nil {
			return fmt.Errorf(
				"%w: call %q has no lowered runtime descriptor",
				ErrBindingUnavailable,
				call.Path,
			)
		}
		mode := workflowsessionRuntime.WorkflowCallMode(call.Mode)
		if mode == "" {
			mode = workflowsessionRuntime.WorkflowCallModeInvoke
		}
		targetNames := workflowCallTargetNames(*lowered, call.TargetUses)
		for _, targetName := range targetNames {
			target, found := program.Targets[targetName]
			if !found {
				return fmt.Errorf(
					"%w: call %q target %q has no prepared target descriptor",
					ErrBindingUnavailable,
					call.Path,
					targetName,
				)
			}
			transport, found := transports[targetName]
			if !found {
				return fmt.Errorf(
					"%w: target %q has no setup-owned transport capability",
					ErrBindingUnavailable,
					targetName,
				)
			}
			if !transport.SupportsMode(mode) {
				return fmt.Errorf(
					"%w: target %q does not support call mode %q",
					ErrBindingUnavailable,
					targetName,
					mode,
				)
			}

			if program.InputBound &&
				workflowTargetRequiresTypedLLMInvocation(target) &&
				lowered.LLMTemplate == nil {
				return fmt.Errorf(
					"%w: call %q target %q requires the explicit typed model or agent invocation form",
					ErrBindingUnavailable,
					call.Path,
					targetName,
				)
			}
			for _, contextUse := range contextUses[call.Path] {
				if workflowTransportAcceptsContext(
					transport,
					contextUse.Name,
				) {
					continue
				}
				return fmt.Errorf(
					"%w: target %q does not support workflow context form %q",
					ErrBindingUnavailable,
					targetName,
					contextUse.Name,
				)
			}

			for _, port := range portUses[call.Path] {
				// A destination override replaces a statically selected
				// target with a prepared synthetic target name. A single
				// selected target still uses the original call-port facts.
				// Dynamic target sets retain target-specific filtering.
				if port.TargetName != "" &&
					len(targetNames) > 1 &&
					port.TargetName != targetName {
					continue
				}

				if !port.ContractKnown {
					return fmt.Errorf(
						"%w: target %q port %q has no prepared callable transport fact",
						ErrBindingUnavailable,
						targetName,
						port.Name,
					)
				}
				switch port.Direction {
				case string(workflowsessionRuntime.WorkflowPortDirectionInput):
					if !transport.InputPorts {
						return fmt.Errorf(
							"%w: target %q does not support workflow input ports",
							ErrBindingUnavailable,
							targetName,
						)
					}
				case string(workflowsessionRuntime.WorkflowPortDirectionOutput):
					if port.Stream {
						if !transport.StreamOutputPorts {
							return fmt.Errorf(
								"%w: target %q does not support streamed output ports",
								ErrBindingUnavailable,
								targetName,
							)
						}
					} else if !transport.OutputPorts {
						return fmt.Errorf(
							"%w: target %q does not support final output ports",
							ErrBindingUnavailable,
							targetName,
						)
					}
				default:
					return fmt.Errorf(
						"%w: target %q port %q has an invalid direction",
						ErrBindingUnavailable,
						targetName,
						port.Name,
					)
				}
			}
		}
	}
	return nil
}

func workflowTargetRequiresTypedLLMInvocation(
	target workflowsessionRuntime.WorkflowTarget,
) bool {
	switch target.Kind {
	case workflowsessionRuntime.WorkflowTargetModel,
		workflowsessionRuntime.WorkflowTargetAgent,
		workflowsessionRuntime.WorkflowTargetProviderTool:
		return true
	default:
		return false
	}
}

func workflowTransportAcceptsContext(
	transport WorkflowInvocationTargetCapabilities,
	name string,
) bool {
	return slices.Contains(transport.ContextForms, wildcardContextForm) ||
		slices.Contains(transport.ContextForms, name)
}
