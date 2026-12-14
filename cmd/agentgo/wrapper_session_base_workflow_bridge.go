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

type baseWorkflowSynchronizer interface {
	SynchronizeBaseSession(ctx context.Context, s basesession.Session) error
	ForgetBaseSession(ctx context.Context, id basesession.SessionID) error
}

// baseWorkflowSessionBridge persists Base checkpoints synchronously and
// forwards committed visibility changes without re-entering Workflow Runtime
// from a Base checkpoint callback.
type baseWorkflowSessionBridge struct {
	mu sync.RWMutex

	checkpoints basesession.CheckpointSink
	workflow    baseWorkflowSynchronizer
	pending     map[basesession.SessionID]baseWorkflowSyncRequest
	latest      map[basesession.SessionID]uint64
	deleted     map[basesession.SessionID]bool
	wake        chan struct{}
	cancel      context.CancelFunc
	done        <-chan struct{}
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

	return b.bindSynchronizer(runtime)
}

func (b *baseWorkflowSessionBridge) UnbindWorkflowRuntime(
	runtime *workflowsessionRuntime.Runtime,
) {
	if b == nil {
		return
	}

	b.mu.Lock()
	var cancel context.CancelFunc
	var done <-chan struct{}
	if runtime == nil || b.workflow == runtime {
		b.workflow = nil
		cancel = b.cancel
		done = b.done
		b.cancel = nil
		b.done = nil
		b.pending = nil
	}
	b.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if done != nil {
		<-done
	}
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

	// BaseSession owns the snapshot boundary. WorkflowSession composes a
	// runtime view without rewriting Base facts.
	return workflow.SynchronizeBaseSession(
		ctx,
		session,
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

	b.queueBaseSession(view.Session)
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

	b.queueBaseDeletion(id)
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

	b.queueBaseDeletion(tombstone.SessionID)
	return deletionErr
}

func baseWorkflowCheckpointCommitted(err error) bool {
	if err == nil {
		return true
	}
	var status baseWorkflowCheckpointStatus
	return errors.As(err, &status) && status.CheckpointCommitted()
}
