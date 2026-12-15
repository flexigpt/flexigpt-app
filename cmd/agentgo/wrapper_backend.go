package main

import (
	"context"
	"errors"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/llmtoolsutil"
	"github.com/flexigpt/llmtools-go/texttool"
)

func (a *App) Ping() string {
	return "pong"
}

func (a *App) GetAppVersion() string {
	return Version
}

func (a *App) ApplyUnifiedDiff(
	req *texttool.ApplyUnifiedDiffArgs,
) (*texttool.ApplyUnifiedDiffOut, error) {
	return withRecoveryResp(func() (*texttool.ApplyUnifiedDiffOut, error) {
		if req == nil {
			return nil, errors.New("invalid arguments: nil request received")
		}
		return llmtoolsutil.ApplyUnifiedDiff(context.Background(), *req)
	})
}

// PickDirectory opens a directory picker without walking the selected tree or
// constructing attachment objects. Workspace setup uses this path-only API.
func (a *App) PickDirectory() (path string, err error) {
	return withRecoveryResp(func() (string, error) {
		return a.pickDirectory()
	})
}

// PickFiles opens a file picker without constructing attachment objects.
// Workspace setup uses it when selecting explicit Context files.
func (a *App) PickFiles(allowMultiple bool) (paths []string, err error) {
	return withRecoveryResp(func() ([]string, error) {
		return a.pickFiles(allowMultiple)
	})
}

func (a *App) pickDirectory() (string, error) {
	paths, err := a.promptOpenPaths(false, true, true, nil)
	if err != nil {
		return "", err
	}

	if len(paths) == 0 {
		return "", nil
	}
	return strings.TrimSpace(paths[0]), nil
}

func (a *App) pickFiles(allowMultiple bool) ([]string, error) {
	paths, err := a.promptOpenPaths(allowMultiple, false, true, nil)
	if err != nil {
		return nil, err
	}

	output := make([]string, 0, len(paths))
	for _, path := range paths {
		if path = strings.TrimSpace(path); path != "" {
			output = append(output, path)
		}
	}
	return output, nil
}
