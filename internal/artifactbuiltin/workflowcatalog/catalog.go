package workflowcatalog

import (
	"bytes"
	"context"
	_ "embed"
	"os"

	"github.com/flexigpt/flexigpt-app/internal/artifactbuiltin"
	installModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/registration"
)

//go:generate go run ./cmd/generate -output catalog_generated.json

//go:embed catalog_generated.json
var generatedCatalogJSON []byte

var generatedCatalog = artifactbuiltin.NewGeneratedPackageCatalog(
	generatedCatalogJSON,
)

const BaseWorkflowArtifactID = "base"

func generatedCatalogValue() (
	installModel.CompiledPackageSet,
	error,
) {
	if !bytes.Equal(
		bytes.TrimSpace(generatedCatalogJSON),
		[]byte("null"),
	) {
		return generatedCatalog.PackageSet()
	}

	// The checked-in seed permits a clean source checkout to start before the
	// generated payload is materialized. `go generate` replaces this seed with
	// a canonical generated package set, after which the normal preload path
	// above is used.
	temporaryDirectory, err := os.MkdirTemp(
		"",
		"flexigpt-workflow-catalog-",
	)
	if err != nil {
		return installModel.CompiledPackageSet{}, err
	}
	defer os.RemoveAll(temporaryDirectory)

	interpretations, err := registration.NewLLMInterpretationRegistry()
	if err != nil {
		return installModel.CompiledPackageSet{}, err
	}
	return Compile(
		context.Background(),
		temporaryDirectory,
		interpretations,
	)
}
