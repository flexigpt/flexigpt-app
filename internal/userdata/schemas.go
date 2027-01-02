package userdata

import (
	"context"
	"fmt"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/storeid"
	"github.com/flexigpt/mapstore-go/jsonencdec"
)

func validateSchema(schema Schema) error {
	if !storeid.Valid(schema.Name) {
		return fmt.Errorf(
			"%w: invalid schema name %q",
			ErrInvalidArgument,
			schema.Name,
		)
	}

	switch schema.Scope {
	case ScopeApp, ScopeUser:
		return nil
	default:
		return fmt.Errorf(
			"%w: unsupported schema scope %q",
			ErrInvalidArgument,
			schema.Scope,
		)
	}
}

func (s *Store) RegisterSchema(
	ctx context.Context,
	request *RegisterSchemaRequest,
) (*RegisterSchemaResponse, error) {
	if request == nil || request.Body == nil {
		return nil, ErrInvalidArgument
	}

	schema := *request.Body

	if err := validateSchema(schema); err != nil {
		return nil, err
	}

	appDir, err := s.appDirectory(ctx, request.AppID)
	if err != nil {
		return nil, err
	}

	raw, err := jsonencdec.StructWithJSONTagsToMap(schema)
	if err != nil {
		return nil, fmt.Errorf(
			"%w: invalid schema definition: %w",
			ErrInvalidArgument,
			err,
		)
	}

	if err := s.ensureFile(
		appDir,
		schemaFilename(schema.Name),
		raw,
		ErrSchemaConflict,
	); err != nil {
		return nil, fmt.Errorf(
			"register schema %q: %w",
			schema.Name,
			err,
		)
	}

	return &RegisterSchemaResponse{}, nil
}

func (s *Store) readSchema(
	appDir string,
	name string,
) (Schema, error) {
	if !storeid.Valid(name) {
		return Schema{}, fmt.Errorf(
			"%w: invalid schema name %q",
			ErrInvalidArgument,
			name,
		)
	}

	raw, err := s.readFile(
		appDir,
		schemaFilename(name),
	)
	if err != nil {
		return Schema{}, err
	}

	if raw == nil {
		return Schema{}, fmt.Errorf(
			"%w: %s",
			ErrSchemaNotFound,
			name,
		)
	}

	var schema Schema

	if err := jsonencdec.MapToStructWithJSONTags(
		raw,
		&schema,
	); err != nil {
		return Schema{}, fmt.Errorf(
			"%w: decode schema %q: %w",
			ErrInvalidStoredData,
			name,
			err,
		)
	}

	if schema.Name != name {
		return Schema{}, fmt.Errorf(
			"%w: schema name mismatch for %q",
			ErrInvalidStoredData,
			name,
		)
	}

	if err := validateSchema(schema); err != nil {
		return Schema{}, fmt.Errorf(
			"%w: %w",
			ErrInvalidStoredData,
			err,
		)
	}

	return schema, nil
}

func (s *Store) listSchemas(
	appDir string,
) ([]Schema, error) {
	names, err := s.listFiles(
		appDir,
		schemaPrefix,
	)
	if err != nil {
		return nil, err
	}

	schemas := make([]Schema, 0, len(names))

	for _, filename := range names {
		name := strings.TrimSuffix(
			strings.TrimPrefix(filename, schemaPrefix),
			jsonExtension,
		)

		schema, err := s.readSchema(appDir, name)
		if err != nil {
			return nil, err
		}

		schemas = append(schemas, schema)
	}

	return schemas, nil
}

func (s *Store) GetSchemas(
	ctx context.Context,
	request *GetSchemasRequest,
) (*GetSchemasResponse, error) {
	if request == nil {
		return nil, ErrInvalidArgument
	}

	appDir, err := s.appDirectory(ctx, request.AppID)
	if err != nil {
		return nil, err
	}

	schemas, err := s.listSchemas(appDir)
	if err != nil {
		return nil, err
	}

	return &GetSchemasResponse{
		Body: schemas,
	}, nil
}
