package workflowruntime

import (
	"testing"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

type noApplicationDefaultModelResolver struct{}

func (noApplicationDefaultModelResolver) ResolveApplicationDefaultModel() (
	*basesession.ArtifactSelection,
	error,
) {
	return nil, nil
}

func TestWorkflowOwnerModelAllowsNoApplicationDefault(t *testing.T) {
	admission := &Admission{
		defaultModelResolver: noApplicationDefaultModelResolver{},
	}

	model, err := admission.workflowOwnerModel(t.Context(), nil)
	if err != nil {
		t.Fatalf("resolve absent application default Model: %v", err)
	}
	if model != nil {
		t.Fatal("absent application default Model returned an Artifact pin")
	}
}
