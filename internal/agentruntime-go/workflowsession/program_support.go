package workflowsession

import (
	"strconv"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	BuiltinRetryBoundaryInterpreterID = "builtin.retry-boundary"
	BuiltinInterpreterVersion         = uint32(1)
)

func NewBuiltinInterpreters() []ProgramInterpreter {
	return []ProgramInterpreter{
		retryBoundaryInterpreter{},
	}
}

func programSnapshot(id string, payload any) (ProgramSnapshot, error) {
	return ProgramSnapshot{
		InterpreterID:      id,
		InterpreterVersion: BuiltinInterpreterVersion,
		Payload:            jsonutil.MustCanonicalValue(payload),
	}, nil
}

func ProgramInterpreterKey(id string, version uint32) string {
	return strings.TrimSpace(id) + "@" + strconv.FormatUint(uint64(version), 10)
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func executionWorkItem(execution Execution, id WorkItemID) *WorkItem {
	for index := range execution.WorkItems {
		if execution.WorkItems[index].ID == id {
			value := execution.WorkItems[index]
			return &value
		}
	}
	return nil
}
