package workflowsession

import (
	"errors"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type WorkflowChannelMessageSnapshot struct {
	ID          string                  `json:"id"`
	Sequence    uint64                  `json:"sequence"`
	Kind        string                  `json:"kind,omitempty"`
	Data        jsonutil.CanonicalValue `json:"data"`
	Correlation jsonutil.CanonicalValue `json:"correlation,omitempty"`
	Time        time.Time               `json:"time"`
}

// captureWorkflowMessages records the authorized channel snapshot used by the
// current evaluation boundary. It does not consume messages or expose channels
// that the current Workflow path cannot read.
func captureWorkflowMessages(
	program WorkflowProgram,
	state *WorkflowState,
	execution Execution,
) error {
	if state == nil {
		return errors.New("workflow state is unavailable")
	}

	// Evaluation uses declaration names, never nested invocation storage names.
	path := state.PendingDeclarationPath
	if path == "" && state.Index < len(program.Root.Steps) {
		path = program.Root.Steps[state.Index].DeclarationPath
	}
	if path == "" {
		path = program.Root.DeclarationPath
	}

	output := make(map[string][]WorkflowChannelMessageSnapshot)
	for _, declaration := range program.Channels {
		declaredName := workflowDeclaredChannelName(program, declaration.Name)
		if !workflowChannelAllows(declaration.Readers, path) {
			continue
		}
		for _, channel := range execution.Channels {
			if channel.Name != declaration.Name {
				continue
			}
			values := make(
				[]WorkflowChannelMessageSnapshot,
				0,
				len(channel.Messages),
			)
			for _, message := range channel.Messages {
				values = append(values, WorkflowChannelMessageSnapshot{
					ID:          message.ID,
					Sequence:    message.Sequence,
					Kind:        message.Kind,
					Data:        message.Data.Clone(),
					Correlation: message.Correlation.Clone(),
					Time:        message.CreatedAt,
				})
			}
			output[declaredName] = values
			break
		}
	}
	value, err := canonicalWorkflowValue(output)
	if err != nil {
		return err
	}
	state.Messages = value
	return nil
}

func workflowDeclaredChannelName(
	program WorkflowProgram,
	physicalName string,
) string {
	for declared, physical := range program.Scope.ChannelAliases {
		if physical == physicalName {
			return declared
		}
	}
	return physicalName
}

// workflowActivationContext reserves context.time for the Runtime logical
// clock. Call context remains otherwise unchanged. This does not feed generic
// Workflow JSON into a model request; it is only CEL evaluation data.
func workflowActivationContext(
	value *jsonutil.CanonicalValue,
	logicalTime time.Time,
) (any, error) {
	contextValues := map[string]jsonutil.CanonicalValue{}
	if value != nil && len(*value) != 0 {
		decoded, err := jsonutil.DecodeCanonicalValue[map[string]jsonutil.CanonicalValue](*value)
		if err != nil {
			return nil, errors.New("workflow context must be an object")
		}
		for key, current := range decoded {
			contextValues[key] = current.Clone()
		}
	}
	contextValues["time"] = jsonutil.MustCanonicalValue(logicalTime.UTC().Format(time.RFC3339Nano))
	return workflowActivationValue(jsonutil.MustCanonicalValue(contextValues))
}
