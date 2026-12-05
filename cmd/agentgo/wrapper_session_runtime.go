package main

import (
	"context"
	"errors"
	"log/slog"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
)

const sessionRuntimeEventName = "session-runtime:event"

type SessionRuntimeWrapper struct {
	mu sync.RWMutex

	runtime          *basesession.Runtime
	eventUnsubscribe func()
	eventDone        chan struct{}
}

func InitSessionRuntimeWrapper(
	wrapper *SessionRuntimeWrapper,
	runtimeValue *basesession.Runtime,
) error {
	if wrapper == nil || runtimeValue == nil {
		return errors.New("session runtime wrapper dependencies are incomplete")
	}

	wrapper.mu.Lock()
	defer wrapper.mu.Unlock()

	if wrapper.runtime != nil {
		return errors.New("session runtime wrapper is already initialized")
	}

	wrapper.runtime = runtimeValue
	return nil
}

func (w *SessionRuntimeWrapper) PrepareUserMessageSkillTemplate(
	command basesession.UserMessageSkillTemplatePreparationRequest,
) (basesession.UserMessageSkillTemplateResult, error) {
	return withSessionRuntime(
		w,
		func(runtimeValue *basesession.Runtime) (basesession.UserMessageSkillTemplateResult, error) {
			return runtimeValue.PrepareUserMessageSkillTemplate(context.Background(), command)
		},
	)
}

func (w *SessionRuntimeWrapper) PreviewInstructionSkill(
	request basesession.InstructionSkillPreviewRequest,
) (basesession.InstructionSkillPreviewResult, error) {
	return withSessionRuntime(
		w,
		func(runtimeValue *basesession.Runtime) (basesession.InstructionSkillPreviewResult, error) {
			return runtimeValue.PreviewInstructionSkill(context.Background(), request)
		},
	)
}

func (w *SessionRuntimeWrapper) OpenAppView(
	command basesession.OpenAppViewCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.OpenAppView(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) ExecuteAppTool(
	command basesession.ExecuteAppToolCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.ExecuteAppTool(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) StageAppContext(
	command basesession.StageAppContextCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.StageAppContext(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) ReadAppResource(
	request basesession.ReadAppResourceRequest,
) (basesession.AppResourceReadResult, error) {
	return withSessionRuntime(
		w,
		func(runtimeValue *basesession.Runtime) (basesession.AppResourceReadResult, error) {
			return runtimeValue.ReadAppResource(context.Background(), request)
		},
	)
}

func (w *SessionRuntimeWrapper) CreateSession(
	command basesession.CreateSessionCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.CreateSession(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) UpdateSessionConfiguration(
	command basesession.UpdateSessionConfigurationCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.UpdateSessionConfiguration(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) RenameSession(
	command basesession.RenameSessionCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.RenameSession(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) DeleteSession(
	command basesession.DeleteSessionCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.DeleteSession(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) StartTurn(
	command basesession.StartTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.StartTurn(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) UpdateContinuationInput(
	command basesession.UpdateContinuationInputCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.UpdateContinuationInput(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) ContinueTurn(
	command basesession.ContinueTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.ContinueTurn(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) ExecuteCalls(
	command basesession.ExecuteCallsCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.ExecuteCalls(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) RetryCall(
	command basesession.RetryCallCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.RetryCall(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) SkipCall(
	command basesession.SkipCallCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.SkipCall(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) CompleteCallAsError(
	command basesession.CompleteCallAsErrorCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.CompleteCallAsError(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) ResolveWait(
	command basesession.ResolveWaitCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.ResolveWait(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) SetAutomationHold(
	command basesession.SetAutomationHoldCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.SetAutomationHold(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) PauseTurn(
	command basesession.PauseTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.PauseTurn(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) ResumeTurn(
	command basesession.ResumeTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.ResumeTurn(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) CancelTurn(
	command basesession.CancelTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.CancelTurn(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) ExecuteDirectTool(
	command basesession.ExecuteDirectToolCommand,
) (basesession.DirectToolResponse, error) {
	return withSessionRuntime(
		w,
		func(runtimeValue *basesession.Runtime) (
			basesession.DirectToolResponse,
			error,
		) {
			return runtimeValue.ExecuteDirectTool(
				context.Background(),
				command,
			)
		},
	)
}

func (w *SessionRuntimeWrapper) ResolveDirectToolWait(
	command basesession.ResolveDirectToolWaitCommand,
) (basesession.DirectToolResponse, error) {
	return withSessionRuntime(
		w,
		func(runtimeValue *basesession.Runtime) (basesession.DirectToolResponse, error) {
			return runtimeValue.ResolveDirectToolWait(context.Background(), command)
		},
	)
}

func (w *SessionRuntimeWrapper) EditAndResend(
	command basesession.EditAndResendCommand,
) (*basesession.CommandReceipt, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (*basesession.CommandReceipt, error) {
		return runtimeValue.EditAndResend(context.Background(), command)
	})
}

func (w *SessionRuntimeWrapper) GetSessionSnapshot(
	sessionID basesession.SessionID,
) (basesession.SessionSnapshot, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (basesession.SessionSnapshot, error) {
		return runtimeValue.GetSessionSnapshot(context.Background(), sessionID)
	})
}

func (w *SessionRuntimeWrapper) GetTurnSnapshot(
	turnID basesession.TurnID,
) (basesession.TurnSnapshot, error) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) (basesession.TurnSnapshot, error) {
		return runtimeValue.GetTurnSnapshot(context.Background(), turnID)
	})
}

func (w *SessionRuntimeWrapper) ListSessions() (
	[]basesession.SessionListItem,
	error,
) {
	return withSessionRuntime(w, func(runtimeValue *basesession.Runtime) ([]basesession.SessionListItem, error) {
		return runtimeValue.ListSessions(context.Background())
	})
}

func withSessionRuntime[T any](
	wrapper *SessionRuntimeWrapper,
	callback func(*basesession.Runtime) (T, error),
) (T, error) {
	return withRecoveryResp(func() (T, error) {
		var zero T
		if wrapper == nil {
			return zero, basesession.ErrRuntimeClosed
		}

		wrapper.mu.RLock()
		runtimeValue := wrapper.runtime
		wrapper.mu.RUnlock()
		if runtimeValue == nil {
			return zero, basesession.ErrRuntimeClosed
		}
		return callback(runtimeValue)
	})
}

// setApplication binds the core subscription to the Wails v3 transport.
// The context controls forwarding lifetime. Snapshots remain authoritative:
// the event is only a notification to refresh attached BaseSession views.
func (w *SessionRuntimeWrapper) setApplication(ctx context.Context, desktop *application.App) {
	if w == nil || ctx == nil || desktop == nil {
		return
	}

	w.mu.Lock()
	previousUnsubscribe := w.eventUnsubscribe
	previousDone := w.eventDone
	w.eventUnsubscribe = nil
	w.eventDone = nil
	runtimeValue := w.runtime
	w.mu.Unlock()

	if previousUnsubscribe != nil {
		previousUnsubscribe()
	}
	if previousDone != nil {
		<-previousDone
	}
	if runtimeValue == nil {
		return
	}

	events, unsubscribe := runtimeValue.Subscribe(256)
	done := make(chan struct{})

	w.mu.Lock()
	if w.runtime != runtimeValue {
		w.mu.Unlock()
		unsubscribe()
		return
	}
	w.eventUnsubscribe = unsubscribe
	w.eventDone = done
	w.mu.Unlock()

	backgroundutil.Launch(
		nil,
		"Wails Session event forwarding",
		func() {
			defer close(done)
			defer unsubscribe()

			for {
				select {
				case <-ctx.Done():
					return
				case event, open := <-events:
					if !open {
						return
					}
					desktop.Event.Emit(sessionRuntimeEventName, event)
				}
			}
		},
		func(failure backgroundutil.PanicFailureError) {
			slog.Error(
				"session Wails event bridge panicked",
				"operation", failure.Operation,
				"error", failure.Error(),
				"stack", string(failure.Stack),
			)
		},
	)
}

func (w *SessionRuntimeWrapper) baseSessionRuntime() *basesession.Runtime {
	if w == nil {
		return nil
	}

	w.mu.RLock()
	runtimeValue := w.runtime
	w.mu.RUnlock()
	return runtimeValue
}

func (w *SessionRuntimeWrapper) directToolService() basesession.DirectToolService {
	runtimeValue := w.baseSessionRuntime()
	if runtimeValue == nil {
		return nil
	}

	return runtimeValue.SharedDirectToolService()
}

func (w *SessionRuntimeWrapper) close() {
	if w == nil {
		return
	}

	w.mu.Lock()
	runtimeValue := w.runtime
	unsubscribe := w.eventUnsubscribe
	done := w.eventDone
	w.runtime = nil
	w.eventUnsubscribe = nil
	w.eventDone = nil
	w.mu.Unlock()

	if unsubscribe != nil {
		unsubscribe()
	}
	if done != nil {
		<-done
	}
	if runtimeValue != nil {
		runtimeValue.Close()
	}
}
