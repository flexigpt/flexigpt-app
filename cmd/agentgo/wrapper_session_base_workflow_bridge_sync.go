package main

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
)

const baseWorkflowSyncRetryInterval = time.Second

type baseWorkflowSyncRequest struct {
	session *basesession.Session
}

func (b *baseWorkflowSessionBridge) bindSynchronizer(
	receiver baseWorkflowSynchronizer,
) error {
	if b == nil || receiver == nil {
		return errors.New("base workflow synchronizer is unavailable")
	}

	b.mu.Lock()
	if b.workflow != nil {
		same := b.workflow == receiver
		b.mu.Unlock()
		if same {
			return nil
		}
		return errors.New("base workflow synchronizer is already bound")
	}

	ctx, cancel := context.WithCancel(context.Background())
	wake := make(chan struct{}, 1)
	done := make(chan struct{})

	b.workflow = receiver
	b.pending = make(map[basesession.SessionID]baseWorkflowSyncRequest)
	b.latest = make(map[basesession.SessionID]uint64)
	b.deleted = make(map[basesession.SessionID]bool)
	b.wake = wake
	b.cancel = cancel
	b.done = done
	b.mu.Unlock()

	backgroundutil.Launch(
		nil,
		"BaseSession checkpoint visibility forwarding",
		func() {
			defer close(done)
			b.forwardCommittedBaseSessions(ctx, receiver, wake)
		},
		nil,
	)
	return nil
}

func (b *baseWorkflowSessionBridge) queueBaseSession(
	session basesession.Session,
) {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.workflow == nil || b.deleted[session.ID] {
		return
	}

	revision := uint64(session.Revision)
	if latest, found := b.latest[session.ID]; found && revision < latest {
		return
	}

	// BaseSession checkpoint views already contain a detached CloneSession
	// value. HandleCheckpoint owns this value after the durable checkpoint
	// returns, so retaining it avoids a second full JSON clone on every
	// checkpoint. The pending map still coalesces to the newest revision.
	value := session
	b.latest[session.ID] = revision
	b.pending[session.ID] = baseWorkflowSyncRequest{session: &value}
	b.wakeSynchronizerLocked()
}

func (b *baseWorkflowSessionBridge) queueBaseDeletion(
	sessionID basesession.SessionID,
) {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.workflow == nil {
		return
	}

	b.deleted[sessionID] = true
	b.pending[sessionID] = baseWorkflowSyncRequest{}
	b.wakeSynchronizerLocked()
}

func (b *baseWorkflowSessionBridge) wakeSynchronizerLocked() {
	select {
	case b.wake <- struct{}{}:
	default:
		// The pending map contains the work. A wake signal is only a hint.
	}
}

func (b *baseWorkflowSessionBridge) takeSyncBatch(
	receiver baseWorkflowSynchronizer,
) map[basesession.SessionID]baseWorkflowSyncRequest {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.workflow != receiver || len(b.pending) == 0 {
		return nil
	}

	batch := b.pending
	b.pending = make(map[basesession.SessionID]baseWorkflowSyncRequest)
	return batch
}

func (b *baseWorkflowSessionBridge) retainFailedSync(
	receiver baseWorkflowSynchronizer,
	sessionID basesession.SessionID,
	request baseWorkflowSyncRequest,
) {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.workflow != receiver {
		return
	}
	if _, newerQueued := b.pending[sessionID]; newerQueued {
		return
	}
	if request.session != nil &&
		(b.deleted[sessionID] ||
			uint64(request.session.Revision) < b.latest[sessionID]) {
		return
	}

	b.pending[sessionID] = request
}

func (b *baseWorkflowSessionBridge) forwardCommittedBaseSessions(
	ctx context.Context,
	receiver baseWorkflowSynchronizer,
	wake <-chan struct{},
) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-wake:
		}

		for {
			batch := b.takeSyncBatch(receiver)
			if len(batch) == 0 {
				break
			}

			retry := false
			for sessionID, request := range batch {
				if ctx.Err() != nil {
					return
				}

				var err error
				if request.session == nil {
					err = receiver.ForgetBaseSession(ctx, sessionID)
				} else {
					err = receiver.SynchronizeBaseSession(ctx, *request.session)
				}
				if err == nil {
					continue
				}
				if ctx.Err() != nil {
					return
				}

				retry = true
				b.retainFailedSync(receiver, sessionID, request)
				slog.Error(
					"forward committed BaseSession visibility",
					"sessionID", sessionID,
					"deleted", request.session == nil,
					"error", err,
				)
			}

			if retry {
				timer := time.NewTimer(baseWorkflowSyncRetryInterval)
				select {
				case <-ctx.Done():
					timer.Stop()
					return
				case <-timer.C:
				}
			}
		}
	}
}
