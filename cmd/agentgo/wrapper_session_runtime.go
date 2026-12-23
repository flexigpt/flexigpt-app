package main

import (
	"errors"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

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
