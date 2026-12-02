package workflowsession

import "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"

type (
	ModelDefaultField             = basesession.ModelDefaultField
	ModelReasoningOverride        = basesession.ModelReasoningOverride
	ModelCacheControlOverride     = basesession.ModelCacheControlOverride
	ModelOutputJSONSchemaOverride = basesession.ModelOutputJSONSchemaOverride
	ModelOutputFormatOverride     = basesession.ModelOutputFormatOverride
	ModelOutputOverride           = basesession.ModelOutputOverride
	ModelDefaultsOverride         = basesession.ModelDefaultsOverride
)

const (
	ModelDefaultFieldAdapterParameters = basesession.ModelDefaultFieldAdapterParameters
	ModelDefaultFieldCacheControl      = basesession.ModelDefaultFieldCacheControl
	ModelDefaultFieldMaxOutputTokens   = basesession.ModelDefaultFieldMaxOutputTokens
	ModelDefaultFieldMaxPromptTokens   = basesession.ModelDefaultFieldMaxPromptTokens
	ModelDefaultFieldOutput            = basesession.ModelDefaultFieldOutput
	ModelDefaultFieldReasoning         = basesession.ModelDefaultFieldReasoning
	ModelDefaultFieldStopSequences     = basesession.ModelDefaultFieldStopSequences
	ModelDefaultFieldStream            = basesession.ModelDefaultFieldStream
	ModelDefaultFieldSystemPrompt      = basesession.ModelDefaultFieldSystemPrompt
	ModelDefaultFieldTemperature       = basesession.ModelDefaultFieldTemperature
	ModelDefaultFieldTimeoutMS         = basesession.ModelDefaultFieldTimeoutMS
)

func MergeModelDefaultsOverride(
	base ModelDefaultsOverride,
	override ModelDefaultsOverride,
) ModelDefaultsOverride {
	return basesession.MergeModelDefaultsOverride(base, override)
}

func EffectiveModelDefaultsOverride(
	value ModelDefaultsOverride,
	temperature *float64,
) ModelDefaultsOverride {
	return basesession.EffectiveModelDefaultsOverride(value, temperature)
}

func HasModelDefaultsOverride(value ModelDefaultsOverride) bool {
	return basesession.HasModelDefaultsOverride(value)
}

func (s WorkspaceSelectionOverrides) Empty() bool {
	return len(s.Context) == 0 &&
		len(s.Skills) == 0 &&
		len(s.MCP) == 0
}
