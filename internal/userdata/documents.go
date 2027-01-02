package userdata

import (
	"context"
	"fmt"
	"path/filepath"
)

// collection is a resolved schema and its physical storage partition.
type collection struct {
	appID  string
	userID string
	schema Schema
	dir    string
}

// collections resolves either a named schema or every schema in a scope.
//
// A named schema determines its own scope.
// Without a schema name, the default scope is user.
func (s *Store) collections(
	ctx context.Context,
	appID string,
	schemaName string,
	userID string,
	scope SchemaScope,
) ([]collection, error) {
	appDir, err := s.appDirectory(ctx, appID)
	if err != nil {
		return nil, err
	}

	var schemas []Schema

	if schemaName != "" {
		schema, err := s.readSchema(appDir, schemaName)
		if err != nil {
			return nil, err
		}

		if scope != "" && scope != schema.Scope {
			return nil, fmt.Errorf(
				"%w: schema %q has scope %q",
				ErrScopeMismatch,
				schemaName,
				schema.Scope,
			)
		}

		scope = schema.Scope
		schemas = []Schema{schema}
	} else {
		if scope == "" {
			scope = ScopeUser
		}

		schemas, err = s.listSchemas(appDir)
		if err != nil {
			return nil, err
		}
	}

	var dataDir string
	var resolvedUserID string

	switch scope {
	case ScopeApp:
		if userID != "" {
			return nil, fmt.Errorf(
				"%w: app-scoped documents do not accept userId",
				ErrScopeMismatch,
			)
		}

		dataDir = filepath.Join(
			appDir,
			sharedDirectory,
		)

	case ScopeUser:
		user, err := s.resolveUser(userID)
		if err != nil {
			return nil, err
		}

		resolvedUserID = user.ID

		dataDir = filepath.Join(
			appDir,
			usersDirectory,
			userPrefix+user.ID,
		)

	default:
		return nil, fmt.Errorf(
			"%w: unsupported scope %q",
			ErrInvalidArgument,
			scope,
		)
	}

	result := make([]collection, 0, len(schemas))

	for _, schema := range schemas {
		if schema.Scope != scope {
			continue
		}

		result = append(result, collection{
			appID:  appID,
			userID: resolvedUserID,
			schema: schema,
			dir: filepath.Join(
				dataDir,
				schemaPrefix+schema.Name,
			),
		})
	}

	return result, nil
}

func (s *Store) resolveDocument(
	ctx context.Context,
	appID string,
	schemaName string,
	userID string,
	documentID string,
) (collection, string, error) {
	if schemaName == "" {
		return collection{}, "", fmt.Errorf(
			"%w: schemaName is required",
			ErrInvalidArgument,
		)
	}

	id, err := normalizeDocumentID(documentID)
	if err != nil {
		return collection{}, "", err
	}

	targets, err := s.collections(
		ctx,
		appID,
		schemaName,
		userID,
		"",
	)
	if err != nil {
		return collection{}, "", err
	}

	if len(targets) != 1 {
		return collection{}, "", ErrSchemaNotFound
	}

	return targets[0], id, nil
}

func (c collection) document(
	id string,
	data map[string]any,
) Document {
	return Document{
		AppID:      c.appID,
		SchemaName: c.schema.Name,
		Scope:      c.schema.Scope,
		UserID:     c.userID,
		DocumentID: id,
		Data:       data,
	}
}

// PutDocument replaces the complete document.
//
// CreateOnly schemas use create-if-absent semantics instead.
func (s *Store) PutDocument(
	ctx context.Context,
	request *PutDocumentRequest,
) (*PutDocumentResponse, error) {
	if request == nil || request.Body == nil {
		return nil, ErrInvalidArgument
	}

	target, id, err := s.resolveDocument(
		ctx,
		request.AppID,
		request.SchemaName,
		request.UserID,
		request.DocumentID,
	)
	if err != nil {
		return nil, err
	}

	data, err := normalizeObject(request.Body)
	if err != nil {
		return nil, err
	}

	filename := documentFilename(id)

	if target.schema.CreateOnly {
		err = s.ensureFile(
			target.dir,
			filename,
			data,
			ErrDocumentConflict,
		)
	} else {
		err = s.files.SetFileData(
			fileKey(target.dir, filename),
			data,
		)
	}

	if err != nil {
		return nil, fmt.Errorf(
			"save document %q in schema %q: %w",
			id,
			target.schema.Name,
			err,
		)
	}

	return &PutDocumentResponse{}, nil
}

// GetDocument returns a nil response body for a missing document.
// Missing applications, schemas, and users remain errors.
func (s *Store) GetDocument(
	ctx context.Context,
	request *GetDocumentRequest,
) (*GetDocumentResponse, error) {
	if request == nil {
		return nil, ErrInvalidArgument
	}

	target, id, err := s.resolveDocument(
		ctx,
		request.AppID,
		request.SchemaName,
		request.UserID,
		request.DocumentID,
	)
	if err != nil {
		return nil, err
	}

	data, err := s.readFile(
		target.dir,
		documentFilename(id),
	)
	if err != nil {
		return nil, err
	}

	if data == nil {
		return &GetDocumentResponse{}, nil
	}

	document := target.document(id, data)

	return &GetDocumentResponse{
		Body: &document,
	}, nil
}

// GetDocuments returns all documents of one schema or all
// documents of one scope within the specified application.
//
// The result is ordered by schema filename and document filename.
// It is not a multi-file transactional snapshot.
func (s *Store) GetDocuments(
	ctx context.Context,
	request *GetDocumentsRequest,
) (*GetDocumentsResponse, error) {
	if request == nil {
		return nil, ErrInvalidArgument
	}

	targets, err := s.collections(
		ctx,
		request.AppID,
		request.SchemaName,
		request.UserID,
		request.Scope,
	)
	if err != nil {
		return nil, err
	}

	documents := make([]Document, 0)

	for _, target := range targets {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		names, err := s.listFiles(
			target.dir,
			documentPrefix,
		)
		if err != nil {
			return nil, err
		}

		for _, filename := range names {
			if err := ctx.Err(); err != nil {
				return nil, err
			}

			id, err := documentIDFromFilename(filename)
			if err != nil {
				return nil, err
			}

			data, err := s.readFile(
				target.dir,
				filename,
			)
			if err != nil {
				return nil, err
			}

			// Another operation may have deleted the document
			// after its filename was discovered.
			if data == nil {
				continue
			}

			documents = append(
				documents,
				target.document(id, data),
			)
		}
	}

	return &GetDocumentsResponse{
		Body: documents,
	}, nil
}

// DeleteDocument deletes a mutable document.
// Deleting an absent document is a successful no-op.
func (s *Store) DeleteDocument(
	ctx context.Context,
	request *DeleteDocumentRequest,
) (*DeleteDocumentResponse, error) {
	if request == nil {
		return nil, ErrInvalidArgument
	}

	target, id, err := s.resolveDocument(
		ctx,
		request.AppID,
		request.SchemaName,
		request.UserID,
		request.DocumentID,
	)
	if err != nil {
		return nil, err
	}

	if target.schema.CreateOnly {
		return nil, fmt.Errorf(
			"%w: %s",
			ErrCreateOnly,
			target.schema.Name,
		)
	}

	filename := documentFilename(id)

	data, err := s.readFile(
		target.dir,
		filename,
	)
	if err != nil {
		return nil, err
	}

	if data == nil {
		return &DeleteDocumentResponse{}, nil
	}

	if err := s.files.DeleteFile(
		fileKey(target.dir, filename),
	); err != nil {
		return nil, fmt.Errorf(
			"delete document %q in schema %q: %w",
			id,
			target.schema.Name,
			err,
		)
	}

	return &DeleteDocumentResponse{}, nil
}
