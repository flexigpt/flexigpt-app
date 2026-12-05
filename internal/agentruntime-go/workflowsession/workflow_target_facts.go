package workflowsession

import (
	"errors"
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// WorkflowTargetTransport is the target-domain transport contract prepared
// before Workflow Runtime creates WorkItems or child ProgramFrames.
type WorkflowTargetTransport struct {
	Modes             []WorkflowCallMode `json:"modes"`
	ContextForms      []string           `json:"contextForms,omitempty"`
	InputPorts        bool               `json:"inputPorts"`
	FinalOutputPorts  bool               `json:"finalOutputPorts"`
	StreamOutputPorts bool               `json:"streamOutputPorts"`
}

// ProviderManagedToolTarget identifies the typed Model child plan that owns a
// provider SDK Tool Artifact.
type ProviderManagedToolTarget struct {
	OwnerModel basesession.ArtifactPin `json:"ownerModel"`
	Artifact   basesession.ArtifactPin `json:"artifact"`
}

// WorkflowRequirementFact records a root Workflow requirement separately from
// callable targets. It is never inserted into WorkflowProgram.Targets.
type WorkflowRequirementFact struct {
	Name     string                   `json:"name"`
	Kind     WorkflowTargetKind       `json:"kind"`
	Artifact *basesession.ArtifactPin `json:"artifact,omitempty"`
}

func (v ProviderManagedToolTarget) Validate() error {
	if err := validatePin(v.OwnerModel); err != nil {
		return err
	}
	return validatePin(v.Artifact)
}

func (v WorkflowRequirementFact) Validate() error {
	if err := validateID("workflow requirement name", v.Name); err != nil {
		return err
	}
	switch v.Kind {
	case WorkflowTargetModel,
		WorkflowTargetAgent,
		WorkflowTargetTool,
		WorkflowTargetMCPTool,
		WorkflowTargetWorkflow,
		WorkflowTargetProviderTool:
		if v.Artifact == nil {
			return errors.New(
				"artifact-backed workflow requirement is invalid",
			)
		}
		return validatePin(*v.Artifact)

	default:
		return errors.New("workflow requirement has an unsupported target kind")
	}
}

func (v WorkflowTargetTransport) Validate() error {
	if len(v.Modes) == 0 {
		return errors.New("workflow target transport has no supported mode")
	}
	seenModes := make(map[WorkflowCallMode]struct{}, len(v.Modes))
	for _, mode := range v.Modes {
		switch mode {
		case WorkflowCallModeInvoke, WorkflowCallModeStart, WorkflowCallModeHandoff:
		default:
			return errors.New("workflow target transport mode is invalid")
		}
		if _, duplicate := seenModes[mode]; duplicate {
			return errors.New("workflow target transport mode is duplicated")
		}
		seenModes[mode] = struct{}{}
	}
	return nil
}

func (v WorkflowTargetTransport) SupportsMode(mode WorkflowCallMode) bool {
	return slices.Contains(v.Modes, mode)
}
