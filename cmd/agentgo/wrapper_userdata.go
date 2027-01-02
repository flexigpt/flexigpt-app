package main

import (
	"context"
	"log/slog"

	"github.com/flexigpt/flexigpt-app/internal/userdata"
)

type UserDataWrapper struct {
	store *userdata.Store
}

func InitUserDataWrapper(
	wrapper *UserDataWrapper,
	baseDir string,
	registry userdata.AppRegistry,
) error {
	if wrapper == nil {
		panic("initialising UserDataWrapper with nil receiver")
	}

	store, err := userdata.NewStore(baseDir, registry)
	if err != nil {
		return err
	}

	wrapper.store = store

	return nil
}

func (w *UserDataWrapper) GetUser(
	request *userdata.GetUserRequest,
) (*userdata.GetUserResponse, error) {
	return withRecoveryResp(func() (*userdata.GetUserResponse, error) {
		return w.store.GetUser(context.Background(), request)
	})
}

func (w *UserDataWrapper) GetUsers(
	request *userdata.GetUsersRequest,
) (*userdata.GetUsersResponse, error) {
	return withRecoveryResp(func() (*userdata.GetUsersResponse, error) {
		return w.store.GetUsers(context.Background(), request)
	})
}

func (w *UserDataWrapper) PutUser(
	request *userdata.PutUserRequest,
) (*userdata.PutUserResponse, error) {
	return withRecoveryResp(func() (*userdata.PutUserResponse, error) {
		return w.store.PutUser(context.Background(), request)
	})
}

func (w *UserDataWrapper) RegisterSchema(
	request *userdata.RegisterSchemaRequest,
) (*userdata.RegisterSchemaResponse, error) {
	return withRecoveryResp(func() (*userdata.RegisterSchemaResponse, error) {
		return w.store.RegisterSchema(context.Background(), request)
	})
}

func (w *UserDataWrapper) GetSchemas(
	request *userdata.GetSchemasRequest,
) (*userdata.GetSchemasResponse, error) {
	return withRecoveryResp(func() (*userdata.GetSchemasResponse, error) {
		return w.store.GetSchemas(context.Background(), request)
	})
}

func (w *UserDataWrapper) PutDocument(
	request *userdata.PutDocumentRequest,
) (*userdata.PutDocumentResponse, error) {
	return withRecoveryResp(func() (*userdata.PutDocumentResponse, error) {
		return w.store.PutDocument(context.Background(), request)
	})
}

func (w *UserDataWrapper) GetDocument(
	request *userdata.GetDocumentRequest,
) (*userdata.GetDocumentResponse, error) {
	return withRecoveryResp(func() (*userdata.GetDocumentResponse, error) {
		return w.store.GetDocument(context.Background(), request)
	})
}

func (w *UserDataWrapper) GetDocuments(
	request *userdata.GetDocumentsRequest,
) (*userdata.GetDocumentsResponse, error) {
	return withRecoveryResp(func() (*userdata.GetDocumentsResponse, error) {
		return w.store.GetDocuments(context.Background(), request)
	})
}

func (w *UserDataWrapper) DeleteDocument(
	request *userdata.DeleteDocumentRequest,
) (*userdata.DeleteDocumentResponse, error) {
	return withRecoveryResp(func() (*userdata.DeleteDocumentResponse, error) {
		return w.store.DeleteDocument(context.Background(), request)
	})
}

func (w *UserDataWrapper) close() {
	if w == nil || w.store == nil {
		return
	}

	if err := w.store.Close(); err != nil {
		slog.Error("close userdata store", "error", err)
	}

	w.store = nil
}
