package artifactbuiltin

import (
	"embed"
	"fmt"
	"io/fs"

	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/topology"
)

//go:embed skills
var embeddedSkillsFS embed.FS

func EmbeddedSkillPackages() (fs.FS, error) {
	return embeddedSubtree(
		embeddedSkillsFS,
		topology.MustBuiltinEmbeddedPackageRoot(
			topology.BuiltinEmbeddedPackageSkills,
		),
	)
}

//go:embed agents
var embeddedAgentsFS embed.FS

func EmbeddedAgentPackages() (fs.FS, error) {
	return embeddedSubtree(
		embeddedAgentsFS,
		topology.MustBuiltinEmbeddedPackageRoot(
			topology.BuiltinEmbeddedPackageAgents,
		),
	)
}

//go:embed workflows
var embeddedWorkflowsFS embed.FS

func EmbeddedWorkflowPackages() (fs.FS, error) {
	return embeddedSubtree(
		embeddedWorkflowsFS,
		topology.MustBuiltinEmbeddedPackageRoot(
			topology.BuiltinEmbeddedPackageWorkflows,
		),
	)
}

//go:embed mcps
var embeddedMCPFS embed.FS

func EmbeddedMCPPackages() (fs.FS, error) {
	return embeddedSubtree(
		embeddedMCPFS,
		topology.MustBuiltinEmbeddedPackageRoot(
			topology.BuiltinEmbeddedPackageMCPs,
		),
	)
}

//go:embed tools
var embeddedToolsFS embed.FS

func EmbeddedToolPackages() (fs.FS, error) {
	return embeddedSubtree(
		embeddedToolsFS,
		topology.MustBuiltinEmbeddedPackageRoot(
			topology.BuiltinEmbeddedPackageTools,
		),
	)
}

func embeddedSubtree(embedded fs.FS, root storeSpec.Locator) (fs.FS, error) {
	if embedded == nil || !fs.ValidPath(string(root)) {
		return nil, fmt.Errorf("invalid embedded built-in root %q", root)
	}
	return fs.Sub(embedded, string(root))
}
