package workflowsession

import (
	"context"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const maximumPublicEventBacklog = 4096

// queueRuntimeEventLocked is called while Runtime.mu is held. A bounded queue
// keeps a slow Wails consumer from creating one goroutine per stream delta.
func (r *Runtime) queueRuntimeEventLocked(event RuntimeEvent) {
	if r.deps.Events == nil {
		return
	}

	id := event.SessionID
	if _, pending := r.eventResyncPending[id]; pending {
		return
	}

	r.publicEventSequences[id]++
	if (r.checkpointPending[id] && event.Kind != RuntimeEventResyncRequired) ||
		len(r.publicEvents) >= maximumPublicEventBacklog {
		r.eventResyncPending[id] = struct{}{}
		r.wakeRuntimeEventsLocked()
		return
	}

	event.EventStreamID = r.publicEventStreamID
	event.EventSequence = r.publicEventSequences[id]
	r.publicEvents = append(r.publicEvents, event)
	r.wakeRuntimeEventsLocked()
}

func (r *Runtime) wakeRuntimeEventsLocked() {
	select {
	case r.publicEventWake <- struct{}{}:
	default:
	}
}

func (r *Runtime) nextRuntimeEvent() (RuntimeEvent, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return RuntimeEvent{}, false
	}

	for id := range r.eventResyncPending {
		if r.checkpointPending[id] || len(r.publicEvents) >= maximumPublicEventBacklog {
			continue
		}
		delete(r.eventResyncPending, id)
		r.publicEventSequences[id]++

		event := RuntimeEvent{
			SessionID: id,
			Kind:      RuntimeEventResyncRequired,
			At:        r.now(),
		}
		if session := r.sessions[id]; session != nil {
			event = r.workflowEventLocked(session, "", RuntimeEventResyncRequired)
		}
		event.EventStreamID = r.publicEventStreamID
		event.EventSequence = r.publicEventSequences[id]
		r.publicEvents = append(r.publicEvents, event)
	}

	if len(r.publicEvents) == 0 {
		return RuntimeEvent{}, false
	}
	event := r.publicEvents[0]
	r.publicEvents[0] = RuntimeEvent{}
	r.publicEvents = r.publicEvents[1:]
	return event, true
}

func (r *Runtime) runRuntimeEventPublisher() {
	for {
		select {
		case <-r.lifecycleCtx.Done():
			return
		case <-r.publicEventWake:
		}

		for {
			event, found := r.nextRuntimeEvent()
			if !found {
				break
			}

			var publishErr error
			backgroundutil.RunSafely(
				"WorkflowSession event publication",
				func() {
					publishErr = r.deps.Events.PublishRuntimeEvent(r.lifecycleCtx, event)
				},
				func(failure backgroundutil.PanicFailureError) {
					publishErr = failure
				},
			)
			if publishErr == nil {
				continue
			}

			r.mu.Lock()
			if !r.closed {
				r.eventResyncPending[event.SessionID] = struct{}{}
				r.wakeRuntimeEventsLocked()
			}
			r.mu.Unlock()

			timer := time.NewTimer(time.Second)
			select {
			case <-r.lifecycleCtx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
			break
		}
	}
}

// GetSessionWithEventCursor captures Workflow state and its public delivery
// watermark under one lock. The application reads Base state afterward.
func (r *Runtime) GetSessionWithEventCursor(
	_ context.Context,
	id basesession.SessionID,
) (workflowSession Session, streamID string, eventSequence uint64, err error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return Session{}, "", 0, ErrRuntimeClosed
	}
	session := r.sessions[id]
	if session == nil {
		return Session{}, "", 0, ErrSessionNotFound
	}
	value := jsonutil.CloneJSONInValue(*session)
	normalizeLegacyBaseTurnAdmissions(&value)
	return value, r.publicEventStreamID, r.publicEventSequences[id], nil
}

// GetSessionLifecycleWithEventCursor reads only lifecycle and public event
// delivery state. It deliberately does not clone the Session aggregate.
func (r *Runtime) GetSessionLifecycleWithEventCursor(
	_ context.Context,
	id basesession.SessionID,
) (
	lifecycle SessionLifecyclePresentation,
	streamID string,
	eventSequence uint64,
	found bool,
	workflowErr error,
) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return SessionLifecyclePresentation{}, "", 0, false, ErrRuntimeClosed
	}

	streamID = r.publicEventStreamID
	eventSequence = r.publicEventSequences[id]
	session := r.sessions[id]
	if session == nil {
		return SessionLifecyclePresentation{},
			streamID,
			eventSequence,
			false,
			nil
	}

	return SessionLifecyclePresentation{
		Ready: session.WorkflowInitialized &&
			session.WorkflowSelection != nil &&
			session.WorkflowInitialization == nil &&
			session.Closing == nil,
		Initialization: cloneSessionInitialization(session.WorkflowInitialization),
		Closing:        jsonutil.CloneJSONInValue(session.Closing),
	}, streamID, eventSequence, true, nil
}
