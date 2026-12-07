package domain

import managedpackageModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/managedpackage/model"

const (
	HydrationSchemaVersion = "workflow-builtins/v1"
	BuiltInInstallerName   = "workflow-builtins"

	BuiltInWorkflowPluginPackageKind = managedpackageModel.PackageKind(
		"workflow-plugin",
	)
)
