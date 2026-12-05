package sessionruntime

import (
	"context"
	"errors"
	"fmt"

	"github.com/flexigpt/agentskills-go/provider"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
)

func (c *coordinator) rehydratePreparedOperation(
	ctx context.Context,
	prepared basesession.OperationPreparation,
) (basesession.OperationPreparation, error) {
	if prepared.State != basesession.PreparationStatePrepared {
		return basesession.OperationPreparation{}, errors.New(
			"replay preparation is not prepared",
		)
	}

	configuration, err := c.models.RehydrateRuntimeConfiguration(
		ctx,
		prepared.RuntimeConfiguration,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	inputs, err := decodeInputUnions(prepared.ProviderInputs)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	currentInputs, err := decodeInputUnions(
		prepared.CurrentProviderInputs,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}
	toolChoices, err := decodeToolChoices(prepared.ProviderToolChoices)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	bindings := preparedBindings{
		byChoice: make(
			map[string]basesession.ToolCallProposal,
			len(prepared.ProviderToolProposals),
		),
		byName: make(
			map[string]basesession.ToolCallProposal,
			len(prepared.ProviderToolProposals),
		),
	}
	for _, proposal := range prepared.ProviderToolProposals {
		if err := proposal.Validate(); err != nil {
			return basesession.OperationPreparation{}, err
		}
		if proposal.ChoiceID != "" {
			bindings.byChoice[proposal.ChoiceID] = proposal
		}
		bindings.byName[proposal.Name] = proposal
	}

	skills, err := c.rehydratePreparedSkills(
		ctx,
		prepared.EffectiveSkills,
	)
	if err != nil {
		return basesession.OperationPreparation{}, err
	}

	prepared.Private = &preparedOperation{
		configuration: configuration,
		inputs:        inputs,
		currentInputs: currentInputs,
		toolChoices:   toolChoices,
		bindings:      bindings,
		skills:        skills,
	}
	return prepared, nil
}

func (c *coordinator) rehydratePreparedSkills(
	ctx context.Context,
	references []basesession.ArtifactReference,
) (preparedSkills, error) {
	if len(references) == 0 {
		return preparedSkills{}, nil
	}

	refs := make([]artifactModel.ArtifactRef, 0, len(references))
	for _, reference := range references {
		ref := artifactModel.ArtifactRef{
			RootID:     rootModel.RootID(reference.RootID),
			ArtifactID: artifactModel.ArtifactID(reference.ArtifactID),
		}
		if err := ref.Validate(); err != nil {
			return preparedSkills{}, err
		}
		refs = append(refs, ref)
	}

	resolved, err := c.skillResolver.ResolveSkills(ctx, refs)
	if err != nil {
		return preparedSkills{}, err
	}
	if len(resolved.Values) != len(refs) {
		return preparedSkills{}, fmt.Errorf(
			"replay Skill resolver returned %d Skills for %d references",
			len(resolved.Values),
			len(refs),
		)
	}

	output := preparedSkills{
		definitions:  make([]provider.SkillDef, 0, len(resolved.Values)),
		pins:         make([]basesession.ArtifactPin, 0, len(resolved.Values)),
		byArtifact:   make(map[string]provider.SkillDef, len(resolved.Values)),
		byDefinition: make(map[provider.SkillDef]basesession.ArtifactReference, len(resolved.Values)),
	}
	for _, value := range resolved.Values {
		reference := sessionArtifactReference(value.Artifact)
		key := referenceKey(reference)
		output.definitions = append(output.definitions, value.Definition)
		output.byArtifact[key] = value.Definition
		output.byDefinition[value.Definition] = reference
		output.pins = append(output.pins, basesession.ArtifactPin{
			RootID:     string(value.Artifact.RootID),
			ArtifactID: string(value.Artifact.ArtifactID),
			Revision:   value.Revision,
			Digest:     value.DefinitionDigest,
		})
	}
	return output, nil
}
