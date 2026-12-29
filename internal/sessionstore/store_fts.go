package sessionstore

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log/slog"
	"path/filepath"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/llmtoolsutil"
	"github.com/flexigpt/llmtools-go/fstool"
	"github.com/flexigpt/mapstore-go"
	"github.com/flexigpt/mapstore-go/ftsengine"
)

func workflowStateFTSValues(
	state workflowsessionRuntime.State,
	title string,
	mtime string,
) map[string]string {
	var action strings.Builder
	for _, a := range state.Activities {
		if a.Visibility != workflowsessionRuntime.ActivityVisibilityUser &&
			a.Visibility != workflowsessionRuntime.ActivityVisibilityBoth {
			continue
		}
		switch a.Kind {
		case workflowsessionRuntime.ActivityKindAction:
			if a.Action != nil {
				action.WriteString(a.Action.Title)
				action.WriteString("\n")
				action.WriteString(a.Action.Summary)
				action.WriteString("\n")
			}
		case workflowsessionRuntime.ActivityKindWorkflow:
			if a.Workflow != nil {
				action.WriteString(a.Workflow.Summary)
				action.WriteString("\n")
			}
		case workflowsessionRuntime.ActivityKindWait:
			if a.Wait != nil {
				action.WriteString(a.Wait.Summary)
				action.WriteString("\n")
			}
		default:
		}
	}
	return map[string]string{
		sessionFTSFieldTitle:     title,
		sessionFTSFieldUser:      "",
		sessionFTSFieldAssistant: "",
		sessionFTSFieldAction:    action.String(),
		sessionFTSFieldOwner:     "",
		sessionFTSFieldMTime:     mtime,
	}
}

func baseSessionFTSValues(session basesession.Session, mtime string) map[string]string {
	var user, assistant, action strings.Builder
	for _, message := range session.Conversation.Messages {
		switch string(message.Role) {
		case sessionFTSFieldUser:
			user.WriteString(message.Text)
			user.WriteString("\n")
		case sessionFTSFieldAssistant:
			assistant.WriteString(message.Text)
			assistant.WriteString("\n")
		}
	}
	for _, turn := range session.Turns {
		if turn.Scope.Isolated {
			continue
		}
		for _, call := range turn.ToolCalls {
			action.WriteString(call.Name)
			action.WriteString("\n")
			action.WriteString(call.DisplayName)
			action.WriteString("\n")
			for _, result := range call.Results {
				action.WriteString(result.Text)
				action.WriteString("\n")
				action.WriteString(result.Error)
				action.WriteString("\n")
			}
		}
	}
	return map[string]string{
		sessionFTSFieldTitle:     session.Title,
		sessionFTSFieldUser:      user.String(),
		sessionFTSFieldAssistant: assistant.String(),
		sessionFTSFieldAction:    action.String(),
		sessionFTSFieldOwner:     sessionOwnerFTSToken(session.Owner),
		sessionFTSFieldMTime:     mtime,
	}
}

func documentFTSValues(document sessionDocument, mtime string) map[string]string {
	output := map[string]string{
		sessionFTSFieldTitle:     "",
		sessionFTSFieldUser:      "",
		sessionFTSFieldAssistant: "",
		sessionFTSFieldAction:    "",
		sessionFTSFieldOwner:     "",
		sessionFTSFieldMTime:     mtime,
	}
	appendValues := func(values map[string]string) {
		if output[sessionFTSFieldTitle] == "" {
			output[sessionFTSFieldTitle] = values[sessionFTSFieldTitle]
		}
		for _, field := range []string{
			sessionFTSFieldUser,
			sessionFTSFieldAssistant,
			sessionFTSFieldAction,
		} {
			output[field] += values[field]
		}
		if output[sessionFTSFieldOwner] == "" {
			output[sessionFTSFieldOwner] = values[sessionFTSFieldOwner]
		}
	}
	if document.Base != nil {
		appendValues(baseSessionFTSValues(*document.Base, mtime))
	}

	if document.Workflow != nil {
		appendValues(workflowStateFTSValues(
			*document.Workflow,
			output[sessionFTSFieldTitle],
			mtime,
		))
	}
	return output
}

// sessionOwnerFTSToken is an exact-token representation of the opaque Session
// owner. A digest prevents FTS tokenization rules from changing owner equality
// semantics for values such as "genericsession".
func sessionOwnerFTSToken(owner basesession.SessionOwner) string {
	owner = basesession.NormalizeSessionOwner(owner)
	sum := sha256.Sum256([]byte(owner))
	return "owner" + hex.EncodeToString(sum[:])
}

// sessionFTSQuery scopes a normal FTS query to the owner field. This is the
// search boundary. Chronological owner listing remains an index operation.
func sessionFTSQuery(
	query string,
	owner basesession.SessionOwner,
) string {
	if owner == "" {
		return query
	}
	ownerTerm := sessionFTSFieldOwner + ":" +
		sessionOwnerFTSToken(owner)
	if strings.TrimSpace(query) == "" {
		return ownerTerm
	}
	return ownerTerm + " AND (" + query + ")"
}

func isSessionDocumentFile(path string) bool {
	return strings.HasSuffix(path, documentExtension)
}

func (s *Store) ftsListener() mapstore.FileListener {
	return func(event mapstore.FileEvent) {
		backgroundutil.RunSafely("SessionStore FTS document notification", func() {
			if !isSessionDocumentFile(event.File) {
				return
			}
			s.ftsMu.Lock()
			defer s.ftsMu.Unlock()
			if s.fts == nil {
				return
			}
			switch event.Op {
			case mapstore.OpSetFile, mapstore.OpResetFile:
				doc, err := decodeStoreDocument(event.Data)
				if err != nil {
					slog.Error("session store FTS adaptation failed", "error", err)
					s.requestDerivedRepair()
					return
				}
				if doc.Kind == sessionDocumentKindDeleted {
					if err := s.fts.Delete(context.Background(), event.File); err != nil {
						slog.Error("session store FTS deletion failed", "error", err)
						s.requestDerivedRepair()
					}
					return
				}
				if doc.Base == nil && doc.Workflow == nil {
					s.requestDerivedRepair()
					return
				}
				mtime, err := storeDocumentMTime(context.Background(), event.File)
				if err != nil {
					slog.Error("session store FTS file observation failed", "error", err)
					s.requestDerivedRepair()
					return
				}
				if err := s.fts.Upsert(
					context.Background(),
					event.File,
					documentFTSValues(doc, mtime),
				); err != nil {
					slog.Error("session store FTS upsert failed", "error", err)
					s.requestDerivedRepair()
				}
			case mapstore.OpDeleteFile:
				if err := s.fts.Delete(context.Background(), event.File); err != nil {
					slog.Error("session store FTS file removal failed", "error", err)
					s.requestDerivedRepair()
				}
			case mapstore.OpSetKey, mapstore.OpDeleteKey:
			}
		}, nil)
	}
}

func (s *Store) reconcileFTS(ctx context.Context) error {
	if s == nil {
		return ErrStoreClosed
	}
	s.ftsMu.Lock()
	defer s.ftsMu.Unlock()
	if s.fts == nil {
		return ErrStoreClosed
	}
	_, err := ftsengine.SyncDirToFTS(
		ctx,
		s.fts,
		filepath.Join(s.baseDir, documentDirectory),
		sessionFTSFieldMTime,
		1000,
		s.syncDocumentToFTS,
	)
	return err
}

func (s *Store) syncDocumentToFTS(
	ctx context.Context,
	_, fullPath string,
	getPreviousComparison ftsengine.GetPrevCmp,
) (ftsengine.SyncDecision, error) {
	skip := ftsengine.SyncDecision{ID: fullPath, Vals: map[string]string{}, Skip: true}
	if !isSessionDocumentFile(fullPath) {
		return skip, nil
	}
	comparison, err := storeDocumentMTime(ctx, fullPath)
	if err != nil {
		return skip, err
	}
	if comparison == getPreviousComparison(fullPath) {
		return ftsengine.SyncDecision{
			ID:        fullPath,
			Vals:      map[string]string{},
			Unchanged: true,
		}, nil
	}

	raw, err := llmtoolsutil.ReadPortableTextFile(
		ctx,
		fullPath,
		maximumDocumentBytes,
	)
	if err != nil {
		return skip, err
	}
	doc, err := decodeStoreDocumentJSON(raw)
	if err != nil {
		return skip, err
	}
	if doc.Kind == sessionDocumentKindDeleted {
		if err := s.fts.Delete(ctx, fullPath); err != nil {
			return skip, err
		}
		return skip, nil
	}
	if doc.Base == nil && doc.Workflow == nil {
		return skip, fmt.Errorf(
			"%w: live FTS document has no session payload",
			ErrInvalidDocument,
		)
	}
	return ftsengine.SyncDecision{
		ID:     fullPath,
		CmpOut: comparison,
		Vals:   documentFTSValues(doc, comparison),
	}, nil
}

func storeDocumentMTime(ctx context.Context, path string) (string, error) {
	value, err := llmtoolsutil.StatPath(ctx, fstool.StatPathArgs{Path: path})
	if err != nil {
		return "", err
	}
	if value == nil || !value.Exists || value.IsDir || value.ModTime == nil {
		return "", fmt.Errorf("%w: session document is unavailable", ErrInvalidDocument)
	}
	return value.ModTime.UTC().Format(time.RFC3339Nano), nil
}
