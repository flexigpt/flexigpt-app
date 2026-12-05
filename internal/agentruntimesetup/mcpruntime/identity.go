package mcpruntime

import (
	"encoding/base64"
	"fmt"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
)

const (
	artifactServerIDPrefix  = "artifact-server:v1:"
	artifactCatalogIDPrefix = "artifact-root:v1:"
)

// ServerIDForArtifact preserves the existing opaque runtime identity format.
func ServerIDForArtifact(
	ref artifactModel.ArtifactRef,
) (mcpServer.ServerID, error) {
	if err := ref.Validate(); err != nil {
		return "", err
	}
	raw := string(ref.RootID) + "\x00" + string(ref.ArtifactID)
	return mcpServer.ServerID(
		artifactServerIDPrefix +
			base64.RawURLEncoding.EncodeToString([]byte(raw)),
	), nil
}

func ServerIDForArtifactPin(
	pin basesession.ArtifactPin,
) (mcpServer.ServerID, error) {
	if err := basesession.ValidateArtifactPin(pin); err != nil {
		return "", err
	}
	return ServerIDForArtifact(artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(pin.RootID),
		ArtifactID: artifactModel.ArtifactID(pin.ArtifactID),
	})
}

func ArtifactRefForServerID(
	id mcpServer.ServerID,
) (artifactModel.ArtifactRef, error) {
	if err := id.Validate(); err != nil {
		return artifactModel.ArtifactRef{}, err
	}
	raw, found := strings.CutPrefix(string(id), artifactServerIDPrefix)
	if !found {
		return artifactModel.ArtifactRef{}, fmt.Errorf(
			"%w: unsupported MCP runtime server ID",
			storeSpec.ErrInvalid,
		)
	}
	decoded, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return artifactModel.ArtifactRef{}, fmt.Errorf(
			"%w: decode MCP runtime server ID: %w",
			storeSpec.ErrInvalid,
			err,
		)
	}
	rootID, artifactID, found := strings.Cut(string(decoded), "\x00")
	if !found {
		return artifactModel.ArtifactRef{}, fmt.Errorf(
			"%w: malformed MCP runtime server ID",
			storeSpec.ErrInvalid,
		)
	}

	ref := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(rootID),
		ArtifactID: artifactModel.ArtifactID(artifactID),
	}
	if err := ref.Validate(); err != nil {
		return artifactModel.ArtifactRef{}, err
	}
	return ref, nil
}

func runtimeCatalogIDForRoot(
	rootID rootModel.RootID,
) (mcpServer.CatalogID, error) {
	if err := rootID.Validate(); err != nil {
		return "", err
	}
	return mcpServer.CatalogID(
		artifactCatalogIDPrefix +
			base64.RawURLEncoding.EncodeToString([]byte(rootID)),
	), nil
}
