package chattrace

import (
	"log/slog"
)

// BackendEnabled - toggle this local constant manually when backend chat tracing is needed.
const BackendEnabled = false

func Log(event string, args ...any) {
	if !BackendEnabled {
		return
	}

	fields := append([]any{"event", event}, args...)
	slog.Info("### chat trace", fields...)
}

func Error(event string, err error, args ...any) {
	if !BackendEnabled {
		return
	}

	fields := append([]any{"event", event}, args...)
	if err != nil {
		fields = append(fields, "error", err)
	}
	slog.Error("### chat trace", fields...)
}
