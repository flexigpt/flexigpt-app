package sessionstorev3

import (
	"context"
	"errors"
	"sort"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type V2SchemaVersion string

const V2SessionSchemaVersion V2SchemaVersion = "session-runtime/v2"

type V2ListSessionsRequest struct {
	PageToken string `json:"pageToken,omitempty"`
	PageSize  int    `json:"pageSize,omitempty"`
}

type V2SearchSessionsRequest struct {
	Query     string `json:"query"`
	PageToken string `json:"pageToken,omitempty"`
	PageSize  int    `json:"pageSize,omitempty"`
}

type V2SessionListItem struct {
	ID           sessionRuntime.SessionID `json:"id"`
	Revision     sessionRuntime.Revision  `json:"revision"`
	Title        string                   `json:"title,omitempty"`
	CreatedAt    time.Time                `json:"createdAt"`
	ModifiedAt   time.Time                `json:"modifiedAt"`
	RunCount     int                      `json:"runCount"`
	ActiveRunIDs []sessionRuntime.RunID   `json:"activeRunIDs,omitempty"`
}

type V2SessionPage struct {
	Items         []V2SessionListItem `json:"items"`
	NextPageToken string              `json:"nextPageToken,omitempty"`
}

type V2ConversationProjection struct {
	SchemaVersion    V2SchemaVersion                    `json:"schemaVersion"`
	SessionID        sessionRuntime.SessionID           `json:"sessionID"`
	SessionRevision  sessionRuntime.Revision            `json:"sessionRevision"`
	Title            string                             `json:"title,omitempty"`
	CreatedAt        time.Time                          `json:"createdAt"`
	ModifiedAt       time.Time                          `json:"modifiedAt"`
	Messages         []sessionRuntime.TranscriptMessage `json:"messages"`
	AssociatedRunIDs []sessionRuntime.RunID             `json:"associatedRunIDs,omitempty"`
}

type V2ListSessionRunsRequest struct {
	SessionID  sessionRuntime.SessionID `json:"sessionID"`
	ActiveOnly bool                     `json:"activeOnly,omitempty"`
	Limit      int                      `json:"limit,omitempty"`
}

type V2RunListItem struct {
	ID               sessionRuntime.RunID       `json:"id"`
	Revision         sessionRuntime.Revision    `json:"revision"`
	State            sessionRuntime.RunState    `json:"state"`
	CreatedAt        time.Time                  `json:"createdAt"`
	UpdatedAt        time.Time                  `json:"updatedAt"`
	PendingWaitCount int                        `json:"pendingWaitCount"`
	Outcome          *sessionRuntime.RunOutcome `json:"outcome,omitempty"`
}

// V2Compatibility is a Store-local transport facade. It contains no separate
// persistence collection and projects only canonical BaseSession facts.
type V2Compatibility struct {
	store *Store
}

// V2Compatibility returns the temporary V2-facing Store facade.
func (s *Store) V2Compatibility() *V2Compatibility {
	if s == nil {
		return nil
	}
	return &V2Compatibility{store: s}
}

func (c *V2Compatibility) ReadSession(
	ctx context.Context,
	id sessionRuntime.SessionID,
	_ bool,
) (sessionRuntime.Session, error) {
	store, err := c.requireStore()
	if err != nil {
		return sessionRuntime.Session{}, err
	}
	if err := ctx.Err(); err != nil {
		return sessionRuntime.Session{}, err
	}
	base, err := store.readBaseSession(basesession.SessionID(id))
	if err != nil {
		return sessionRuntime.Session{}, err
	}
	return projectV2Session(ctx, store, base)
}

func (c *V2Compatibility) ReadConversation(
	ctx context.Context,
	id sessionRuntime.SessionID,
	forceFetch bool,
) (V2ConversationProjection, error) {
	session, err := c.ReadSession(ctx, id, forceFetch)
	if err != nil {
		return V2ConversationProjection{}, err
	}
	return V2ConversationProjection{
		SchemaVersion:    V2SessionSchemaVersion,
		SessionID:        session.ID,
		SessionRevision:  session.Revision,
		Title:            session.Title,
		CreatedAt:        session.CreatedAt,
		ModifiedAt:       session.UpdatedAt,
		Messages:         session.Transcript,
		AssociatedRunIDs: append([]sessionRuntime.RunID(nil), session.RunIDs...),
	}, nil
}

func (c *V2Compatibility) ReadRun(
	ctx context.Context,
	sessionID sessionRuntime.SessionID,
	runID sessionRuntime.RunID,
	_ bool,
) (sessionRuntime.RunSnapshot, error) {
	store, err := c.requireStore()
	if err != nil {
		return sessionRuntime.RunSnapshot{}, err
	}
	if err := ctx.Err(); err != nil {
		return sessionRuntime.RunSnapshot{}, err
	}
	base, err := store.readBaseSession(basesession.SessionID(sessionID))
	if err != nil {
		return sessionRuntime.RunSnapshot{}, err
	}
	for _, turn := range base.Turns {
		if string(turn.ID) != string(runID) {
			continue
		}
		run, err := projectV2Turn(ctx, store, base, turn)
		if err != nil {
			return sessionRuntime.RunSnapshot{}, err
		}
		return sessionRuntime.RunSnapshot{
			SessionID:       sessionID,
			SessionRevision: sessionRuntime.Revision(base.Revision),
			Run:             run,
		}, nil
	}
	return sessionRuntime.RunSnapshot{}, ErrRunNotFound
}

func (c *V2Compatibility) ListSessionRuns(
	ctx context.Context,
	request V2ListSessionRunsRequest,
) ([]V2RunListItem, error) {
	store, err := c.requireStore()
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	base, err := store.readBaseSession(basesession.SessionID(request.SessionID))
	if err != nil {
		return nil, err
	}

	output := make([]V2RunListItem, 0, len(base.Turns))
	for _, turn := range base.Turns {
		if request.ActiveOnly && turn.State.Terminal() {
			continue
		}
		outcome, err := projectV2TurnOutcome(turn.Outcome)
		if err != nil {
			return nil, err
		}
		waitCount := 0
		for _, wait := range turn.Waits {
			if wait.Status == basesession.WaitStatusPending ||
				wait.Status == basesession.WaitStatusResolving {
				waitCount++
			}
		}
		output = append(output, V2RunListItem{
			ID:               sessionRuntime.RunID(turn.ID),
			Revision:         sessionRuntime.Revision(turn.Revision),
			State:            sessionRuntime.RunState(turn.State),
			CreatedAt:        turn.CreatedAt,
			UpdatedAt:        turn.UpdatedAt,
			PendingWaitCount: waitCount,
			Outcome:          outcome,
		})
	}
	sort.Slice(output, func(left, right int) bool {
		if !output[left].UpdatedAt.Equal(output[right].UpdatedAt) {
			return output[left].UpdatedAt.After(output[right].UpdatedAt)
		}
		return output[left].ID > output[right].ID
	})
	if request.Limit > 0 && len(output) > request.Limit {
		output = output[:request.Limit]
	}
	return output, nil
}

func (c *V2Compatibility) ListSessions(
	ctx context.Context,
	request V2ListSessionsRequest,
) (V2SessionPage, error) {
	store, err := c.requireStore()
	if err != nil {
		return V2SessionPage{}, err
	}
	if err := ctx.Err(); err != nil {
		return V2SessionPage{}, err
	}
	page, err := store.ListSessions(ListSessionsRequest{
		PageToken: request.PageToken,
		PageSize:  request.PageSize,
	})
	if err != nil {
		return V2SessionPage{}, err
	}
	items := make([]V2SessionListItem, 0, len(page.Items))
	for _, item := range page.Items {
		base, readErr := store.readBaseSession(item.ID)
		if errors.Is(readErr, ErrSessionNotFound) {
			continue
		}
		if readErr != nil {
			return V2SessionPage{}, readErr
		}
		items = append(items, projectV2SessionListItem(base))
	}
	return V2SessionPage{
		Items:         items,
		NextPageToken: page.NextPageToken,
	}, nil
}

func (c *V2Compatibility) SearchSessions(
	ctx context.Context,
	request V2SearchSessionsRequest,
) (V2SessionPage, error) {
	store, err := c.requireStore()
	if err != nil {
		return V2SessionPage{}, err
	}
	page, err := store.SearchSessions(ctx, SearchSessionsRequest{
		Query:     request.Query,
		PageToken: request.PageToken,
		PageSize:  request.PageSize,
	})
	if err != nil {
		return V2SessionPage{}, err
	}
	items := make([]V2SessionListItem, 0, len(page.Items))
	for _, item := range page.Items {
		base, readErr := store.readBaseSession(item.ID)
		if errors.Is(readErr, ErrSessionNotFound) {
			continue
		}
		if readErr != nil {
			return V2SessionPage{}, readErr
		}
		items = append(items, projectV2SessionListItem(base))
	}
	return V2SessionPage{
		Items:         items,
		NextPageToken: page.NextPageToken,
	}, nil
}

// ExportSession exports the canonical base-session document. It does not
// recreate the removed V2 document envelope.
func (c *V2Compatibility) ExportSession(
	ctx context.Context,
	id sessionRuntime.SessionID,
) ([]byte, error) {
	store, err := c.requireStore()
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	base, err := store.readBaseSession(basesession.SessionID(id))
	if err != nil {
		return nil, err
	}
	return jsonutil.EncodeCanonical(base)
}

func (c *V2Compatibility) requireStore() (*Store, error) {
	if c == nil || c.store == nil {
		return nil, ErrStoreClosed
	}
	return c.store, nil
}
