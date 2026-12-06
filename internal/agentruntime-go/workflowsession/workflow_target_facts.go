package workflowsession

import (
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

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
