package workflowcatalog

import (
	"fmt"

	installFlow "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install"
	installModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
)

type InstallerDependencies struct {
	Hydrator installModel.CompiledHydrationCoordinator
}

func NewInstaller(
	dependencies InstallerDependencies,
) (*installFlow.CatalogInstaller, error) {
	if dependencies.Hydrator == nil {
		return nil, fmt.Errorf(
			"%w: workflow generated catalog installer dependencies are incomplete",
			storeSpec.ErrInvalid,
		)
	}

	set, err := generatedCatalogValue()
	if err != nil {
		return nil, err
	}

	return installFlow.NewCatalogInstaller(
		set,
		dependencies.Hydrator,
		nil,
	)
}
