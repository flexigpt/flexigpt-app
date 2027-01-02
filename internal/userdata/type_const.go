// Package userdata provides generic application-scoped and
// user-scoped JSON document storage.
package userdata

import (
	"context"
	"errors"
)

const (
	DirectoryName = "userdata_v1"

	DefaultUserID   = "default"
	DefaultUserName = "Default User"

	DefaultDocumentID  = "singleton"
	MaxDocumentIDBytes = 100
)

const (
	usersFile = "users.json"

	appsDirectory   = "apps"
	usersDirectory  = "users"
	sharedDirectory = "shared"

	appPrefix      = "app-"
	userPrefix     = "user-"
	schemaPrefix   = "schema-"
	documentPrefix = "doc-"

	jsonExtension = ".json"
)

var (
	ErrInvalidArgument = errors.New("invalid userdata argument")

	ErrAppNotRegistered = errors.New("application not registered")

	ErrUserNotFound = errors.New("user not found")
	ErrDefaultUser  = errors.New("default user cannot be modified")

	ErrSchemaNotFound = errors.New("schema not found")
	ErrSchemaConflict = errors.New("schema registration conflict")
	ErrScopeMismatch  = errors.New("schema scope mismatch")

	ErrCreateOnly       = errors.New("schema is create-only")
	ErrDocumentConflict = errors.New("document already exists with different content")

	ErrInvalidStoredData = errors.New("invalid stored userdata")
)

// AppRegistry is implemented by setting.SettingStore.
//
// The userdata package does not own application registration.
type AppRegistry interface {
	IsAppRegistered(
		ctx context.Context,
		appID string,
	) (bool, error)
}

type User struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type SchemaScope string

const (
	ScopeApp  SchemaScope = "app"
	ScopeUser SchemaScope = "user"
)

// Schema describes a named document type.
//
// Definition is optional, application-owned metadata.
// The store does not interpret or validate its contents.
type Schema struct {
	Name       string         `json:"name"`
	Scope      SchemaScope    `json:"scope"`
	CreateOnly bool           `json:"createOnly,omitempty"`
	Definition map[string]any `json:"definition,omitempty"`
}

// Document is the logical representation returned to consumers.
//
// The data file contains only Data. The other fields are derived
// from the registered schema and storage location.
type Document struct {
	AppID      string         `json:"appId"`
	SchemaName string         `json:"schemaName"`
	Scope      SchemaScope    `json:"scope"`
	UserID     string         `json:"userId,omitempty"`
	DocumentID string         `json:"documentId"`
	Data       map[string]any `json:"data"`
}

func defaultUser() User {
	return User{
		ID:   DefaultUserID,
		Name: DefaultUserName,
	}
}
