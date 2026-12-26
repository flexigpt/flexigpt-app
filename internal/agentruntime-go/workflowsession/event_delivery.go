package workflowsession

import (
	"context"
	"errors"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	maximumPublicEventBacklog = 4096
	maximumPublicEventReplay  = 8192
)

// queueRuntimeEventLocked is called while Runtime.mu is held. A bounded queue
// keeps a slow Wails consumer from creating one goroutine per stream delta.
func (r *Runtime) queueRuntimeEventLocked(event RuntimeEvent) {
	if r.deps.Events == nil {
		return
	}

	id := event.SessionID
	if _, pending := r.eventResyncPending[id]; pending &&
		event.Kind != RuntimeEventSessionDeleted {
		return
	}
	if event.Kind == RuntimeEventSessionDeleted {
		delete(r.eventResyncPending, id)
	}

	r.publicEventSequences[id]++
	if ((r.checkpointPending[id] &&
		event.Kind != RuntimeEventResyncRequired) ||
		len(r.publicEvents) >= maximumPublicEventBacklog) &&
		event.Kind != RuntimeEventSessionDeleted {
		r.eventResyncPending[id] = struct{}{}
		r.wakeRuntimeEventsLocked()
		return
	}

	event.EventStreamID = r.publicEventStreamID
	event.EventSequence = r.publicEventSequences[id]
	r.publicEvents = append(r.publicEvents, event)
	r.appendRuntimeEventHistoryLocked(event)
	r.wakeRuntimeEventsLocked()
}

func (r *Runtime) appendRuntimeEventHistoryLocked(event RuntimeEvent) {
	if r == nil || event.SessionID == "" {
		return
	}
	if r.publicEventHistory == nil {
		r.publicEventHistory = make(map[basesession.SessionID][]RuntimeEvent)
	}
	//nolint:gocritic // New slice.
	history := append(
		r.publicEventHistory[event.SessionID],
		jsonutil.CloneJSONInValue(event),
	)
	if len(history) > maximumPublicEventReplay {
		history = append(
			[]RuntimeEvent(nil),
			history[len(history)-maximumPublicEventReplay:]...,
		)
	}
	r.publicEventHistory[event.SessionID] = history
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
		r.appendRuntimeEventHistoryLocked(event)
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

// GetSessionAndBaseSnapshotWithEventCursor establishes a Workflow event
// queue barrier while the caller reads the canonical Base snapshot. Events
// that race this read are delivered after the cursor and can be replayed.
func (r *Runtime) GetSessionAndBaseSnapshotWithEventCursor(
	_ context.Context,
	id basesession.SessionID,
	readBase func() (basesession.SessionSnapshot, error),
) (
	workflowSession Session,
	baseSnapshot basesession.SessionSnapshot,
	streamID string,
	eventSequence uint64,
	err error,
) {
	if readBase == nil {
		return Session{}, basesession.SessionSnapshot{}, "", 0,
			errors.New("base snapshot reader is required")
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return Session{}, basesession.SessionSnapshot{}, "", 0, ErrRuntimeClosed
	}
	session := r.sessions[id]
	if session == nil {
		return Session{}, basesession.SessionSnapshot{}, "", 0, ErrSessionNotFound
	}

	baseSnapshot, err = readBase()
	if err != nil {
		return Session{}, basesession.SessionSnapshot{}, "", 0, err
	}
	if baseSnapshot.Session.ID != id {
		return Session{}, basesession.SessionSnapshot{}, "", 0,
			errors.New("base snapshot belongs to another session")
	}

	value := jsonutil.CloneJSONInValue(*session)
	normalizeLegacyBaseTurnAdmissions(&value)
	return value, baseSnapshot, r.publicEventStreamID,
		r.publicEventSequences[id], nil
}

// GetRuntimeEventsSince returns a contiguous replay only when the requested
// cursor is still retained in the current stream. Callers must full-read when
// Available is false.
func (r *Runtime) GetRuntimeEventsSince(
	_ context.Context,
	id basesession.SessionID,
	streamID string,
	afterEventSequence uint64,
) (RuntimeEventReplayResult, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return RuntimeEventReplayResult{}, ErrRuntimeClosed
	}

	result := RuntimeEventReplayResult{
		SessionID:           id,
		EventStreamID:       r.publicEventStreamID,
		AfterEventSequence:  afterEventSequence,
		LatestEventSequence: r.publicEventSequences[id],
		Events:              []RuntimeEvent{},
	}
	if streamID != r.publicEventStreamID {
		return result, nil
	}
	if _, pending := r.eventResyncPending[id]; pending {
		return result, nil
	}
	if afterEventSequence > result.LatestEventSequence {
		return result, nil
	}
	if afterEventSequence == result.LatestEventSequence {
		result.Available = true
		return result, nil
	}

	history := r.publicEventHistory[id]
	if len(history) == 0 ||
		history[0].EventSequence > afterEventSequence+1 {
		return result, nil
	}
	for _, event := range history {
		if event.EventSequence <= afterEventSequence {
			continue
		}
		result.Events = append(
			result.Events,
			jsonutil.CloneJSONInValue(event),
		)
	}
	if len(result.Events) == 0 ||
		result.Events[0].EventSequence != afterEventSequence+1 ||
		result.Events[len(result.Events)-1].EventSequence != result.LatestEventSequence {
		result.Events = []RuntimeEvent{}
		return result, nil
	}
	result.Available = true
	return result, nil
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
