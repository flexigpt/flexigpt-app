package main

import (
	"context"
	"log/slog"
	"strings"
)

const logSource = "frontend"

// LogAPI receives browser-side logs through an explicit Wails
// service. It deliberately does not expose Fatal: frontend code must never be
// able to terminate the desktop process.
type LogAPI struct {
	logger *slog.Logger
}

func NewLogAPI(logger *slog.Logger) *LogAPI {
	api := &LogAPI{}
	api.setLogger(logger)
	return api
}

func (s *LogAPI) Debug(message string) {
	s.log(slog.LevelDebug, message)
}

func (s *LogAPI) Info(message string) {
	s.log(slog.LevelInfo, message)
}

func (s *LogAPI) Warn(message string) {
	s.log(slog.LevelWarn, message)
}

func (s *LogAPI) Error(message string) {
	s.log(slog.LevelError, message)
}

func (s *LogAPI) log(level slog.Level, message string) {
	if strings.TrimSpace(message) == "" {
		return
	}

	logger := slog.Default()
	if s != nil && s.logger != nil {
		logger = s.logger
	}

	logger.Log(
		context.Background(),
		level,
		message,
		"source",
		logSource,
	)
}

func (s *LogAPI) setLogger(logger *slog.Logger) {
	if s == nil {
		return
	}
	if logger == nil {
		logger = slog.Default()
	}
	s.logger = logger
}
