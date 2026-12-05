package skillruntime

import (
	"context"
	"errors"

	"github.com/flexigpt/agentskills-go/document"
	"github.com/flexigpt/agentskills-go/provider"
	agentskillsRuntime "github.com/flexigpt/agentskills-go/runtime"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
)

// InstructionRenderer renders an instruction-mode Skill without creating a
// Workflow-owned Skill session.
type InstructionRenderer struct {
	resolver *Resolver
	runtime  *skillRuntime.Service
}

func NewInstructionRenderer(
	resolver *Resolver,
	runtime *skillRuntime.Service,
) (*InstructionRenderer, error) {
	if resolver == nil || runtime == nil {
		return nil, errors.New(
			"instruction Skill renderer dependencies are incomplete",
		)
	}
	return &InstructionRenderer{
		resolver: resolver,
		runtime:  runtime,
	}, nil
}

func (r *InstructionRenderer) Instruction(
	ctx context.Context,
	selection basesession.ArtifactSelection,
) (string, error) {
	if r == nil || r.resolver == nil || r.runtime == nil {
		return "", errors.New("instruction Skill renderer is unavailable")
	}

	ref := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(selection.RootID),
		ArtifactID: artifactModel.ArtifactID(selection.ArtifactID),
	}
	if err := ref.Validate(); err != nil {
		return "", err
	}

	resolved, err := r.resolver.ResolveSkills(
		ctx,
		[]artifactModel.ArtifactRef{ref},
	)
	if err != nil {
		return "", err
	}
	if len(resolved.Values) != 1 ||
		resolved.Values[0].Artifact != ref {
		return "", errors.New(
			"instruction Skill resolver returned an unexpected Skill",
		)
	}

	value := resolved.Values[0]
	if !value.Enabled {
		return "", errors.New("instruction Skill is disabled")
	}
	if selection.ExpectedRevision != 0 &&
		selection.ExpectedRevision != value.Revision {
		return "", errors.New("instruction Skill revision changed")
	}
	if selection.ExpectedDigest != "" &&
		selection.ExpectedDigest != value.DefinitionDigest {
		return "", errors.New("instruction Skill definition changed")
	}

	records, err := r.runtime.ListAgentSkills(
		ctx,
		&agentskillsRuntime.SkillListFilter{
			AllowSkills: []provider.SkillDef{value.Definition},
		},
	)
	if err != nil {
		return "", err
	}
	for _, record := range records {
		if record.Def != value.Definition {
			continue
		}
		insert, supported := document.NormalizeSkillInsert(record.Insert)
		if !supported || insert != document.SkillInsertInstructions {
			return "", errors.New(
				"selected Skill does not provide instruction content",
			)
		}

		rendered, renderErr := r.runtime.RenderSkill(
			ctx,
			&skillRuntime.RenderSkillRequest{
				Body: &skillRuntime.RenderSkillRequestBody{
					Definition: value.Definition,
					Arguments:  map[string]string{},
				},
			},
		)
		if renderErr != nil {
			return "", renderErr
		}
		if rendered == nil || rendered.Body == nil {
			return "", errors.New(
				"instruction Skill runtime returned no rendered content",
			)
		}
		return rendered.Body.Text, nil
	}

	return "", errors.New(
		"instruction Skill runtime did not index the selected Skill",
	)
}
