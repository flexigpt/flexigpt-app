package main

import (
	"context"
	"errors"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/llmtoolsutil"

	"github.com/flexigpt/llmtools-go/exectool"
	"github.com/flexigpt/llmtools-go/fstool"
	llmtoolsSpec "github.com/flexigpt/llmtools-go/spec"
	"github.com/flexigpt/llmtools-go/texttool"
	"github.com/flexigpt/llmtools-go/webtool"
)

type BackendAPI struct {
	attachmentAPI *AttachmentAPI
}

func NewBackendAPI(
	attachmentAPI *AttachmentAPI,
) *BackendAPI {
	return &BackendAPI{
		attachmentAPI: attachmentAPI,
	}
}

func (a *BackendAPI) Ping() string {
	return "pong"
}

func (a *BackendAPI) GetAppVersion() string {
	return Version
}

func (a *BackendAPI) ApplyUnifiedDiff(
	req *texttool.ApplyUnifiedDiffArgs,
) (*texttool.ApplyUnifiedDiffOut, error) {
	return withRecoveryResp(func() (*texttool.ApplyUnifiedDiffOut, error) {
		if req == nil {
			return nil, errors.New("invalid arguments: nil request received")
		}
		return llmtoolsutil.ApplyUnifiedDiff(context.Background(), *req)
	})
}

func (a *BackendAPI) ShellCommand(
	req *exectool.ShellCommandArgs,
) (*exectool.ShellCommandOut, error) {
	return withRecoveryResp(func() (*exectool.ShellCommandOut, error) {
		if req == nil {
			return nil, errors.New("invalid arguments: nil request received")
		}
		return llmtoolsutil.ShellCommand(context.Background(), *req)
	})
}

func (a *BackendAPI) ReadFile(
	req *fstool.ReadFileArgs,
) ([]llmtoolsSpec.ToolOutputUnion, error) {
	return withRecoveryResp(func() ([]llmtoolsSpec.ToolOutputUnion, error) {
		if req == nil {
			return nil, errors.New("invalid arguments: nil request received")
		}
		return llmtoolsutil.ReadFile(context.Background(), *req)
	})
}

// FetchURL fetches an HTTP/HTTPS URL.
// Default auto mode returns compact text for HTML/text/PDF and image/file outputs for binary URLs.
// Use startIndex to continue truncated text.
func (a *BackendAPI) FetchURL(
	req *webtool.FetchURLArgs,
) ([]llmtoolsSpec.ToolOutputUnion, error) {
	return withRecoveryResp(func() ([]llmtoolsSpec.ToolOutputUnion, error) {
		if req == nil {
			return nil, errors.New("invalid arguments: nil request received")
		}
		return llmtoolsutil.FetchURL(context.Background(), *req)
	})
}

// PickDirectory opens a directory picker without walking the selected tree or
// constructing attachment objects. Workspace setup uses this path-only API.
func (a *BackendAPI) PickDirectory() (path string, err error) {
	return withRecoveryResp(func() (string, error) {
		return a.pickDirectory()
	})
}

// PickFiles opens a file picker without constructing attachment objects.
// Workspace setup uses it when selecting explicit Context files.
func (a *BackendAPI) PickFiles(allowMultiple bool) (paths []string, err error) {
	return withRecoveryResp(func() ([]string, error) {
		return a.pickFiles(allowMultiple)
	})
}

func (a *BackendAPI) pickDirectory() (string, error) {
	if a == nil || a.attachmentAPI == nil {
		return "", errors.New("attachment API is not initialized")
	}
	paths, err := a.attachmentAPI.promptOpenPaths(false, true, true, nil)
	if err != nil {
		return "", err
	}

	if len(paths) == 0 {
		return "", nil
	}
	return strings.TrimSpace(paths[0]), nil
}

func (a *BackendAPI) pickFiles(allowMultiple bool) ([]string, error) {
	if a == nil || a.attachmentAPI == nil {
		return nil, errors.New("attachment API is not initialized")
	}
	paths, err := a.attachmentAPI.promptOpenPaths(allowMultiple, false, true, nil)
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
