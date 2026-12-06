package basesession

import (
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

// ModelUsageTokenCount projects provider usage into the Base-owned token
// accounting value used by external graph observers.
func ModelUsageTokenCount(value *inferenceSpec.Usage) (int, error) {
	if value == nil {
		return 0, nil
	}

	raw, err := jsonutil.EncodeCanonical(value)
	if err != nil {
		return 0, err
	}

	var usage struct {
		InputTokens      int `json:"inputTokens"`
		OutputTokens     int `json:"outputTokens"`
		PromptTokens     int `json:"promptTokens"`
		CompletionTokens int `json:"completionTokens"`
		TotalTokens      int `json:"totalTokens"`
	}
	if err := jsonutil.DecodeCanonicalInto(raw, &usage); err != nil {
		return 0, err
	}

	if usage.TotalTokens != 0 {
		return usage.TotalTokens, nil
	}
	if usage.InputTokens+usage.OutputTokens != 0 {
		return usage.InputTokens + usage.OutputTokens, nil
	}
	return usage.PromptTokens + usage.CompletionTokens, nil
}
