package main

import (
	"context"
	"errors"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

type baseWorkflowCheckpointStatus interface {
	CheckpointCommitted() bool
}

// baseWorkflowSessionBridge serializes BaseSession checkpoint visibility and
// Workflow runtime synchronization. It does not own normal Session behavior.
type baseWorkflowSessionBridge struct {
	mu sync.RWMutex

	checkpoints basesession.CheckpointSink
	workflow    *workflowsessionRuntime.Runtime
}

func newBaseWorkflowSessionBridge(
	checkpoints basesession.CheckpointSink,
) *baseWorkflowSessionBridge {
	return &baseWorkflowSessionBridge{
		checkpoints: checkpoints,
	}
}

func (b *baseWorkflowSessionBridge) BindWorkflowRuntime(
	runtime *workflowsessionRuntime.Runtime,
) error {
	if b == nil || runtime == nil {
		return errors.New("base workflow session bridge dependencies are incomplete")
	}

	b.mu.Lock()
	b.workflow = runtime
	b.mu.Unlock()
	return nil
}

func (b *baseWorkflowSessionBridge) UnbindWorkflowRuntime(
	runtime *workflowsessionRuntime.Runtime,
) {
	if b == nil {
		return
	}

	b.mu.Lock()
	if runtime == nil || b.workflow == runtime {
		b.workflow = nil
	}
	b.mu.Unlock()
}

func (b *baseWorkflowSessionBridge) EnsureBaseSession(
	ctx context.Context,
	session basesession.Session,
) error {
	if b == nil {
		return errors.New("base workflow session bridge is unavailable")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := session.Validate(); err != nil {
		return err
	}

	b.mu.RLock()
	workflow := b.workflow
	b.mu.RUnlock()
	if workflow == nil {
		return nil
	}

	// The BaseSession command that made this Session reachable already
	// checkpointed it. Rewriting it here would create a duplicate BaseSession
	// mutation and can reorder Workflow command admission.
	return workflow.SynchronizeBaseSession(
		ctx,
		basesession.CloneSession(session),
	)
}

func (b *baseWorkflowSessionBridge) HandleCheckpoint(
	ctx context.Context,
	view basesession.CheckpointView,
) error {
	if b == nil || b.checkpoints == nil {
		return errors.New("base workflow checkpoint bridge is unavailable")
	}
	if ctx == nil {
		ctx = context.Background()
	}

	checkpointErr := b.checkpoints.HandleCheckpoint(ctx, view)
	if !baseWorkflowCheckpointCommitted(checkpointErr) {
		return checkpointErr
	}

	b.mu.RLock()
	workflow := b.workflow
	b.mu.RUnlock()
	if workflow == nil {
		return checkpointErr
	}

	syncErr := workflow.SynchronizeBaseSession(ctx, view.Session)
	if syncErr != nil {
		return errors.Join(checkpointErr, syncErr)
	}
	return checkpointErr
}

func (b *baseWorkflowSessionBridge) HandleSessionDeleted(
	ctx context.Context,
	id basesession.SessionID,
) error {
	if b == nil || b.checkpoints == nil {
		return errors.New("base workflow checkpoint bridge is unavailable")
	}
	if ctx == nil {
		ctx = context.Background()
	}

	deletionSink, found := b.checkpoints.(basesession.SessionDeletionSink)
	if !found {
		return errors.New("base workflow checkpoint bridge cannot persist session deletion")
	}

	deletionErr := deletionSink.HandleSessionDeleted(ctx, id)
	if !baseWorkflowCheckpointCommitted(deletionErr) {
		return deletionErr
	}

	b.mu.RLock()
	workflow := b.workflow
	b.mu.RUnlock()
	if workflow == nil {
		return deletionErr
	}

	syncErr := workflow.ForgetBaseSession(ctx, id)
	if syncErr != nil {
		return errors.Join(deletionErr, syncErr)
	}
	return deletionErr
}

// HandleBaseSessionTombstone persists the BaseSession deletion command record
// before it removes the process-local Workflow projection. This preserves
// BaseSession delete-command idempotency across process restart.
func (b *baseWorkflowSessionBridge) HandleBaseSessionTombstone(
	ctx context.Context,
	tombstone basesession.SessionTombstone,
) error {
	if b == nil || b.checkpoints == nil {
		return errors.New("base workflow checkpoint bridge is unavailable")
	}
	if err := tombstone.Validate(); err != nil {
		return err
	}
	if ctx == nil {
		ctx = context.Background()
	}

	deletionSink, found := b.checkpoints.(basesession.SessionTombstoneSink)
	if !found {
		return b.HandleSessionDeleted(ctx, tombstone.SessionID)
	}

	deletionErr := deletionSink.HandleBaseSessionTombstone(ctx, tombstone)
	if !baseWorkflowCheckpointCommitted(deletionErr) {
		return deletionErr
	}

	b.mu.RLock()
	workflow := b.workflow
	b.mu.RUnlock()
	if workflow == nil {
		return deletionErr
	}

	syncErr := workflow.ForgetBaseSession(ctx, tombstone.SessionID)
	if syncErr != nil {
		return errors.Join(deletionErr, syncErr)
	}
	return deletionErr
}

func baseWorkflowCheckpointCommitted(err error) bool {
	if err == nil {
		return true
	}
	var status baseWorkflowCheckpointStatus
	return errors.As(err, &status) && status.CheckpointCommitted()
}
