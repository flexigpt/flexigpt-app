package internal

import (
	"context"
	"errors"
	"fmt"

	installModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	sourceModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
)

func (c *Service) PrepareTopologyPackageHydrations(
	ctx context.Context,
	installerNames []string,
	desiredValues []installModel.PackageHydration,
) (installModel.PackageHydrationPreparation, error) {
	if err := root.RequireInstallerPrivilege(ctx); err != nil {
		return installModel.PackageHydrationPreparation{}, err
	}

	installers := make(map[string]struct{}, len(installerNames))
	for index, installerName := range installerNames {
		if err := installModel.ValidateHydrationInstallerName(installerName); err != nil {
			return installModel.PackageHydrationPreparation{}, fmt.Errorf(
				"package hydration installer %d: %w",
				index,
				err,
			)
		}
		if _, duplicate := installers[installerName]; duplicate {
			return installModel.PackageHydrationPreparation{}, fmt.Errorf(
				"%w: duplicate package hydration installer %q",
				storeSpec.ErrInvalid,
				installerName,
			)
		}
		installers[installerName] = struct{}{}
	}

	desired, err := installModel.NormalizePackageHydrations(desiredValues)
	if err != nil {
		return installModel.PackageHydrationPreparation{}, err
	}

	preparation := installModel.PackageHydrationPreparation{
		Current: make(
			map[installModel.PackageHydrationKey]bool,
			len(desired),
		),
		Stale: make([]installModel.PackageHydration, 0),
	}
	desiredByKey := make(
		map[installModel.PackageHydrationKey]installModel.PackageHydration,
		len(desired),
	)
	sourceCurrent := make(map[string]bool)
	sourceChecked := make(map[string]struct{})
	for _, desiredValue := range desired {
		if _, found := installers[desiredValue.Key.InstallerName]; !found {
			return installModel.PackageHydrationPreparation{}, fmt.Errorf(
				"%w: package hydration %q/%q has no participating installer",
				storeSpec.ErrInvalid,
				desiredValue.Key.InstallerName,
				desiredValue.Key.Scope,
			)
		}
		if !c.isProtectedRoot(desiredValue.RootID) {
			return installModel.PackageHydrationPreparation{}, fmt.Errorf(
				"%w: package hydration root %q is not protected",
				storeSpec.ErrProtected,
				desiredValue.RootID,
			)
		}
		desiredByKey[desiredValue.Key] = desiredValue
		preparation.Current[desiredValue.Key] = false
	}

	persisted, err := c.metadata.ListTopologyPackageHydrations(ctx)
	if err != nil {
		return installModel.PackageHydrationPreparation{}, err
	}
	for _, persistedValue := range persisted {
		if _, managed := installers[persistedValue.Key.InstallerName]; !managed {
			continue
		}
		desiredValue, wanted := desiredByKey[persistedValue.Key]
		if !wanted {
			preparation.Stale = append(
				preparation.Stale,
				persistedValue.Clone(),
			)
			continue
		}
		if !equalTopologyPackageHydration(persistedValue, desiredValue) {
			continue
		}

		key := string(desiredValue.RootID) + "\x00" +
			string(desiredValue.SourceID)
		current, checked := sourceCurrent[key]
		if _, found := sourceChecked[key]; !found {
			current, err = c.compiledSourceContentCurrent(
				ctx,
				desiredValue.RootID,
				desiredValue.SourceID,
			)
			if err != nil {
				return installModel.PackageHydrationPreparation{}, err
			}
			sourceCurrent[key] = current
			sourceChecked[key] = struct{}{}
		}
		if checked || current {
			preparation.Current[persistedValue.Key] = true
		}
	}

	stale, err := installModel.NormalizePackageHydrations(preparation.Stale)
	if err != nil {
		return installModel.PackageHydrationPreparation{}, err
	}
	preparation.Stale = stale
	return preparation.Clone(), nil
}

func (c *Service) compiledSourceContentCurrent(
	ctx context.Context,
	rootID rootModel.RootID,
	sourceID sourceModel.SourceID,
) (bool, error) {
	inspection, err := c.Refresh.InspectSource(ctx, rootID, sourceID)
	if err == nil {
		return inspection.IsContentCurrent(), nil
	}

	switch {
	case errors.Is(err, storeSpec.ErrSourceUnavailable),
		errors.Is(err, storeSpec.ErrSourceNotFound),
		errors.Is(err, storeSpec.ErrRootNotFound),
		errors.Is(err, storeSpec.ErrRefreshStateNotFound):
		// A matching hydration marker is insufficient when the source cannot
		// be inspected. Force a complete source batch repair after topology
		// reconciliation recreates or reuses the managed Source.
		return false, nil
	default:
		return false, err
	}
}

func (c *Service) CommitTopologyPackageHydration(
	ctx context.Context,
	value installModel.PackageHydration,
) error {
	if err := root.RequireInstallerPrivilege(ctx); err != nil {
		return err
	}
	if err := value.Validate(); err != nil {
		return err
	}
	if !c.isProtectedRoot(value.RootID) {
		return fmt.Errorf(
			"%w: package hydration root %q is not protected",
			storeSpec.ErrProtected,
			value.RootID,
		)
	}
	if _, err := c.Roots.Get(ctx, value.RootID); err != nil {
		return err
	}
	if _, err := c.Sources.Get(ctx, value.RootID, value.SourceID); err != nil {
		return err
	}
	return c.metadata.PutTopologyPackageHydration(ctx, value)
}

func (c *Service) DeleteTopologyPackageHydration(
	ctx context.Context,
	value installModel.PackageHydration,
) error {
	if err := root.RequireInstallerPrivilege(ctx); err != nil {
		return err
	}
	if err := value.Validate(); err != nil {
		return err
	}
	return c.metadata.DeleteTopologyPackageHydration(ctx, value.Key)
}

func equalTopologyPackageHydration(
	left installModel.PackageHydration,
	right installModel.PackageHydration,
) bool {
	return left.Key == right.Key &&
		left.RootID == right.RootID &&
		left.SourceID == right.SourceID &&
		left.Fingerprint == right.Fingerprint
}
