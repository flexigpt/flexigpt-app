package userdata

// Users.

type GetUserRequest struct {
	UserID string `json:"userId,omitempty"`
}

type GetUserResponse struct {
	Body *User
}

type GetUsersRequest struct{}

type GetUsersResponse struct {
	Body []User
}

type PutUserRequest struct {
	Body *User
}

type PutUserResponse struct{}

// Schemas.

type RegisterSchemaRequest struct {
	AppID string `json:"appId" required:"true"`
	Body  *Schema
}

type RegisterSchemaResponse struct{}

type GetSchemasRequest struct {
	AppID string `json:"appId" required:"true"`
}

type GetSchemasResponse struct {
	Body []Schema
}

// Documents.

type PutDocumentRequest struct {
	AppID      string `json:"appId"                required:"true"`
	SchemaName string `json:"schemaName"           required:"true"`
	UserID     string `json:"userId,omitempty"`
	DocumentID string `json:"documentId,omitempty"`

	Body map[string]any
}

type PutDocumentResponse struct{}

type GetDocumentRequest struct {
	AppID      string `json:"appId"                required:"true"`
	SchemaName string `json:"schemaName"           required:"true"`
	UserID     string `json:"userId,omitempty"`
	DocumentID string `json:"documentId,omitempty"`
}

type GetDocumentResponse struct {
	// Body is nil when the requested document does not exist.
	Body *Document
}

type GetDocumentsRequest struct {
	AppID      string      `json:"appId"                required:"true"`
	SchemaName string      `json:"schemaName,omitempty"`
	UserID     string      `json:"userId,omitempty"`
	Scope      SchemaScope `json:"scope,omitempty"`
}

type GetDocumentsResponse struct {
	Body []Document
}

type DeleteDocumentRequest struct {
	AppID      string `json:"appId"                required:"true"`
	SchemaName string `json:"schemaName"           required:"true"`
	UserID     string `json:"userId,omitempty"`
	DocumentID string `json:"documentId,omitempty"`
}

type DeleteDocumentResponse struct{}
