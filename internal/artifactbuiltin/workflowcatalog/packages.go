package workflowcatalog

import (
	"context"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strings"

	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/managedpackage"
	managedpackageModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/source/managedpackage/model"
	storeSpec "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/spec"
	"github.com/flexigpt/flexigpt-app/internal/artifactsetup/topology"
	"github.com/flexigpt/flexigpt-app/internal/cryptoutil"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/declaration"
	coreinterpretation "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/declaration/interpretation"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/support"
	pluginv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/plugin/contract/v1"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
	workflowDomain "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/domain"
	"github.com/flexigpt/flexigpt-app/internal/yamlutil"
)

type PreparedPackage struct {
	EmbeddedPackageRoot storeSpec.Locator
	PackageAddress      managedpackageModel.ManagedPackageAddress
	PluginDocumentFile  storeSpec.Locator
	PackageFiles        []managedpackageModel.ManagedPackageFile
	Expectations        []ArtifactExpectation
}

type ArtifactExpectation struct {
	Locator          storeSpec.Locator
	Subresource      storeSpec.SubresourceLocator
	Kind             artifactModel.ArtifactKind
	LogicalName      storeSpec.LogicalName
	LogicalVersion   storeSpec.LogicalVersion
	DefinitionDigest cryptoutil.Digest
}

func PreparePackages(
	ctx context.Context,
	packages fs.FS,
	interpretations *coreinterpretation.Registry,
	documents support.Documents,
) ([]PreparedPackage, error) {
	if interpretations == nil {
		return nil, fmt.Errorf(
			"%w: workflow package interpretation registry is nil",
			storeSpec.ErrInvalid,
		)
	}
	if err := documents.Validate(); err != nil {
		return nil, err
	}
	if packages == nil {
		return nil, fmt.Errorf(
			"%w: embedded workflow package filesystem is nil",
			storeSpec.ErrInvalid,
		)
	}

	roots, err := managedpackage.DirectPackageRoots(packages)
	if err != nil {
		return nil, err
	}

	output := make([]PreparedPackage, 0, len(roots))
	for _, packageRoot := range roots {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		prepared, prepareErr := preparePackage(
			ctx,
			packages,
			packageRoot,
			interpretations,
			documents,
		)
		if prepareErr != nil {
			return nil, prepareErr
		}
		output = append(output, prepared)
	}

	if err := validatePreparedPackageIdentities(output); err != nil {
		return nil, err
	}
	return output, nil
}

func preparePackage(
	ctx context.Context,
	packages fs.FS,
	packageRoot storeSpec.Locator,
	interpretations *coreinterpretation.Registry,
	documents support.Documents,
) (PreparedPackage, error) {
	files, err := managedpackage.ReadPackageFiles(ctx, packages, packageRoot)
	if err != nil {
		return PreparedPackage{}, err
	}
	files, err = managedpackageModel.NormalizeManagedPackageFiles(files)
	if err != nil {
		return PreparedPackage{}, err
	}

	documentFile, document, found, err := managedpackageModel.PackageFileContentOneOf(
		files,
		topology.PluginDocumentFiles(),
	)
	if err != nil {
		return PreparedPackage{}, err
	}
	if !found {
		return PreparedPackage{}, fmt.Errorf(
			"%w: embedded workflow package %q lacks a Plugin document",
			storeSpec.ErrInvalid,
			packageRoot,
		)
	}

	_, expectations, err := canonicalPluginPackage(
		documentFile,
		document,
		files,
		interpretations,
		documents,
	)
	if err != nil {
		return PreparedPackage{}, fmt.Errorf(
			"decode embedded canonical workflow Plugin %q: %w",
			packageRoot,
			err,
		)
	}

	packageName := storeSpec.LogicalName(path.Base(string(packageRoot)))
	if err := packageName.Validate(); err != nil {
		return PreparedPackage{}, err
	}
	address, err := managedpackageModel.NewManagedPackageAddress(
		workflowDomain.BuiltInWorkflowPluginPackageKind,
		packageName,
		topology.UnversionedPackageVersion(),
	)
	if err != nil {
		return PreparedPackage{}, err
	}

	return PreparedPackage{
		EmbeddedPackageRoot: packageRoot,
		PackageAddress:      address,
		PluginDocumentFile:  documentFile,
		PackageFiles:        files,
		Expectations:        expectations,
	}, nil
}

func canonicalPluginPackage(
	documentFile storeSpec.Locator,
	document []byte,
	files []managedpackageModel.ManagedPackageFile,
	interpretations *coreinterpretation.Registry,
	documents support.Documents,
) (
	pluginv1.PluginDocument,
	[]ArtifactExpectation,
	error,
) {
	raw, err := yamlutil.CanonicalObjectJSON(
		document,
		storeSpec.MaxDefinitionBytes,
	)
	if err != nil {
		return pluginv1.PluginDocument{}, nil, err
	}

	entry, err := declaration.DecodeCanonicalEntryJSON(raw)
	if err != nil {
		return pluginv1.PluginDocument{}, nil, err
	}
	if entry.Header().Type != declaration.TypePlugin {
		return pluginv1.PluginDocument{}, nil, fmt.Errorf(
			"%w: built-in workflow package root must be a Plugin",
			storeSpec.ErrInvalid,
		)
	}
	plugin, err := pluginv1.DecodePluginEntry(entry)
	if err != nil {
		return pluginv1.PluginDocument{}, nil, err
	}

	expectations, err := expectationsForDocument(
		documentFile,
		entry,
		interpretations,
	)
	if err != nil {
		return pluginv1.PluginDocument{}, nil, err
	}

	filesByLocator := make(map[storeSpec.Locator][]byte, len(files))
	for _, file := range files {
		filesByLocator[file.Locator] = file.Content
	}

	seenNames := make(map[storeSpec.LogicalName]storeSpec.Locator)
	seenDocuments := make(map[storeSpec.Locator]struct{})

	for index, member := range plugin.Members {
		form, formErr := member.MemberForm()
		if formErr != nil {
			return pluginv1.PluginDocument{}, nil, formErr
		}
		if form != declaration.MemberNamed {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in workflow Plugin member %d must be a named external Workflow reference",
				storeSpec.ErrInvalid,
				index,
			)
		}

		header := member.Header()
		if header.Type != declaration.TypeWorkflow {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in workflow Plugin member %d has type %q",
				storeSpec.ErrInvalid,
				index,
				header.Type,
			)
		}
		if header.Locator == nil {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in Workflow %q requires a package-local locator",
				storeSpec.ErrInvalid,
				header.Name,
			)
		}

		relationship, relationshipErr := member.Relationship()
		if relationshipErr != nil {
			return pluginv1.PluginDocument{}, nil, relationshipErr
		}
		if relationship.Scope != "" {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in Workflow %q cannot use lookup scope",
				storeSpec.ErrInvalid,
				header.Name,
			)
		}

		workflowLocator, locatorErr := declaration.ResolveSourceRelativePathLocator(
			*header.Locator,
			documentFile,
		)
		if locatorErr != nil {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"built-in Workflow %q locator: %w",
				header.Name,
				locatorErr,
			)
		}

		documentName, nameErr := packageWorkflowDocumentName(
			documents,
			workflowLocator,
		)
		if nameErr != nil {
			return pluginv1.PluginDocument{}, nil, nameErr
		}
		if header.Name != string(documentName) {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in Workflow member name %q does not match packaged document name %q",
				storeSpec.ErrInvalid,
				header.Name,
				documentName,
			)
		}

		name := storeSpec.LogicalName(header.Name)
		if previous, duplicate := seenNames[name]; duplicate {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in workflow Plugin references Workflow %q at both %q and %q",
				storeSpec.ErrIdentityConflict,
				name,
				previous,
				workflowLocator,
			)
		}
		seenNames[name] = workflowLocator

		if _, duplicate := seenDocuments[workflowLocator]; duplicate {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in workflow Plugin references document %q more than once",
				storeSpec.ErrIdentityConflict,
				workflowLocator,
			)
		}

		content, exists := filesByLocator[workflowLocator]
		if !exists {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in Workflow %q locator does not identify a packaged Workflow document",
				storeSpec.ErrInvalid,
				header.Name,
			)
		}

		workflowEntry, workflowDocument, workflowErr := canonicalWorkflowDocument(content)
		if workflowErr != nil {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"validate built-in Workflow %q: %w",
				header.Name,
				workflowErr,
			)
		}
		if workflowDocument.Locator != nil {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in Workflow %q cannot be a source-selected alias",
				storeSpec.ErrInvalid,
				header.Name,
			)
		}
		if workflowDocument.Name != header.Name {
			return pluginv1.PluginDocument{}, nil, fmt.Errorf(
				"%w: built-in Workflow document name differs from Plugin member %q",
				storeSpec.ErrInvalid,
				header.Name,
			)
		}

		workflowExpectations, expectationErr := expectationsForDocument(
			workflowLocator,
			workflowEntry,
			interpretations,
		)
		if expectationErr != nil {
			return pluginv1.PluginDocument{}, nil, expectationErr
		}

		seenDocuments[workflowLocator] = struct{}{}
		expectations = append(expectations, workflowExpectations...)
	}

	for locator := range filesByLocator {
		filename := storeSpec.Locator(path.Base(string(locator)))
		if !topology.IsWorkflowPackageDocument(filename) {
			continue
		}
		if _, found := seenDocuments[locator]; found {
			continue
		}
		return pluginv1.PluginDocument{}, nil, fmt.Errorf(
			"%w: built-in Workflow document %q is not referenced by Plugin %q",
			storeSpec.ErrInvalid,
			locator,
			plugin.Name,
		)
	}

	sortExpectations(expectations)
	return plugin, expectations, nil
}

func canonicalWorkflowDocument(
	content []byte,
) (declaration.Entry, workflowv1.WorkflowDocument, error) {
	raw, err := yamlutil.CanonicalObjectJSON(
		content,
		storeSpec.MaxDefinitionBytes,
	)
	if err != nil {
		return declaration.Entry{}, workflowv1.WorkflowDocument{}, err
	}

	document, err := workflowv1.DecodeWorkflowJSON(raw)
	if err != nil {
		return declaration.Entry{}, workflowv1.WorkflowDocument{}, err
	}
	definition, err := workflowv1.DefinitionForDocument(document)
	if err != nil {
		return declaration.Entry{}, workflowv1.WorkflowDocument{}, err
	}
	entry, err := declaration.DecodeCanonicalEntryJSON(definition.Body)
	if err != nil {
		return declaration.Entry{}, workflowv1.WorkflowDocument{}, err
	}
	return entry, document, nil
}

func expectationsForDocument(
	locator storeSpec.Locator,
	entry declaration.Entry,
	interpretations *coreinterpretation.Registry,
) ([]ArtifactExpectation, error) {
	namedEntries, err := interpretations.WalkNamedEntries(entry)
	if err != nil {
		return nil, err
	}

	output := make([]ArtifactExpectation, 0, len(namedEntries))
	for _, named := range namedEntries {
		definition, definitionErr := interpretations.DefinitionForEntry(
			named.Entry,
		)
		if definitionErr != nil {
			return nil, definitionErr
		}
		output = append(output, ArtifactExpectation{
			Locator:          locator,
			Subresource:      named.SubresourceLocator,
			Kind:             definition.Kind,
			LogicalName:      definition.LogicalName,
			LogicalVersion:   definition.LogicalVersion,
			DefinitionDigest: definition.Digest,
		})
	}
	return output, nil
}

func workflowDocuments() (support.Documents, error) {
	defaultDocument, err := topology.DefaultDocumentFile(
		topology.DocumentUseWorkflowPackage,
	)
	if err != nil {
		return support.Documents{}, err
	}
	decoderID, err := topology.DefaultDocumentDecoderID(
		topology.DocumentUseWorkflowPackage,
	)
	if err != nil {
		return support.Documents{}, err
	}
	files, err := topology.DocumentFiles(topology.DocumentUseWorkflowPackage)
	if err != nil {
		return support.Documents{}, err
	}
	patterns, err := topology.DocumentPatterns(
		topology.DocumentUseWorkflowPackage,
	)
	if err != nil {
		return support.Documents{}, err
	}

	value := support.Documents{
		Default: support.Document{
			Locator:   defaultDocument,
			DecoderID: decoderID,
		},
		Files:    files,
		Patterns: patterns,
	}
	return value, value.Validate()
}

func packageWorkflowDocumentName(
	documents support.Documents,
	locator storeSpec.Locator,
) (storeSpec.LogicalName, error) {
	if err := locator.ValidatePortable(false); err != nil {
		return "", err
	}

	segments := strings.Split(string(locator), "/")
	if len(segments) != 2 ||
		!topology.IsWorkflowPackageDocument(
			documents.Default.Locator,
		) ||
		storeSpec.Locator(segments[1]) != documents.Default.Locator {
		return "", fmt.Errorf(
			"%w: built-in Workflow document %q must use <name>/<configured-workflow-document>",
			storeSpec.ErrInvalid,
			locator,
		)
	}

	name := storeSpec.LogicalName(segments[0])
	if err := name.Validate(); err != nil {
		return "", err
	}
	return name, nil
}

type preparedArtifactIdentity struct {
	kind    artifactModel.ArtifactKind
	name    storeSpec.LogicalName
	version storeSpec.LogicalVersion
}

func validatePreparedPackageIdentities(
	packages []PreparedPackage,
) error {
	seen := make(map[preparedArtifactIdentity]storeSpec.Locator)

	for _, packageValue := range packages {
		if err := packageValue.PackageAddress.Validate(); err != nil {
			return err
		}
		for _, expected := range packageValue.Expectations {
			if err := expected.Locator.ValidatePortable(false); err != nil {
				return err
			}
			if err := expected.Subresource.Validate(); err != nil {
				return err
			}
			if err := expected.Kind.Validate(); err != nil {
				return err
			}
			if err := expected.LogicalName.Validate(); err != nil {
				return err
			}
			if err := expected.LogicalVersion.Validate(true); err != nil {
				return err
			}
			if err := cryptoutil.ValidateDigest(
				expected.DefinitionDigest,
			); err != nil {
				return err
			}

			identity := preparedArtifactIdentity{
				kind:    expected.Kind,
				name:    expected.LogicalName,
				version: expected.LogicalVersion,
			}
			if previous, duplicate := seen[identity]; duplicate {
				return fmt.Errorf(
					"%w: embedded workflow packages %q and %q both provide %q/%q/%q",
					storeSpec.ErrConflict,
					previous,
					packageValue.EmbeddedPackageRoot,
					expected.Kind,
					expected.LogicalName,
					expected.LogicalVersion,
				)
			}
			seen[identity] = packageValue.EmbeddedPackageRoot
		}
	}
	return nil
}

func sortExpectations(
	values []ArtifactExpectation,
) {
	sort.Slice(values, func(left, right int) bool {
		if values[left].Locator != values[right].Locator {
			return values[left].Locator < values[right].Locator
		}
		if values[left].Subresource != values[right].Subresource {
			return values[left].Subresource < values[right].Subresource
		}
		if values[left].Kind != values[right].Kind {
			return values[left].Kind < values[right].Kind
		}
		if values[left].LogicalName != values[right].LogicalName {
			return values[left].LogicalName < values[right].LogicalName
		}
		return values[left].LogicalVersion < values[right].LogicalVersion
	})
}
