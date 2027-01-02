import type {
	DeleteUserDataDocumentArgs,
	GetUserDataDocumentArgs,
	GetUserDataDocumentsArgs,
	PutUserDataDocumentArgs,
	UserDataDocument,
	UserDataSchema,
	UserDataUser,
} from '@/appsdk/users/spec/user';
import type { IUserDataAppAPI } from '@/appsdk/users/spec/user_app_interface';
import { UserDataSchemaScope } from '@/appsdk/users/spec/user';

import type {
	DeleteDocumentRequest as WailsDeleteDocumentRequest,
	Document as WailsDocument,
	GetDocumentRequest as WailsGetDocumentRequest,
	GetDocumentsRequest as WailsGetDocumentsRequest,
	GetSchemasRequest as WailsGetSchemasRequest,
	GetUserRequest as WailsGetUserRequest,
	GetUsersRequest as WailsGetUsersRequest,
	PutDocumentRequest as WailsPutDocumentRequest,
	PutUserRequest as WailsPutUserRequest,
	RegisterSchemaRequest as WailsRegisterSchemaRequest,
	Schema as WailsSchema,
	SchemaScope as WailsSchemaScope,
	User as WailsUser,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/internal/userdata/models';
import { enumFromWails, enumToWails, fromWails, jsonObjectFromWails, toWails } from '@/apis/apiutils/transport';
import {
	DeleteDocument,
	GetDocument,
	GetDocuments,
	GetSchemas,
	GetUser,
	GetUsers,
	PutDocument,
	PutUser,
	RegisterSchema,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/userdatawrapper';

type WailsRecord = Record<string, unknown>;

function responseFromWails<T>(value: T | null | undefined, operation: string): T {
	if (value === null || value === undefined) {
		throw new Error(`${operation} returned an empty response.`);
	}

	return value;
}

function bodyFromWails<T>(value: T | null | undefined, field: string): T {
	if (value === null || value === undefined) {
		throw new Error(`${field} returned an empty response body.`);
	}

	return value;
}

function listFromWails<T>(value: T[] | null | undefined): T[] {
	return value ?? [];
}

function recordFromWails(value: unknown): WailsRecord {
	return fromWails<WailsRecord>(value);
}

function schemaScopeToWails(scope: UserDataSchemaScope, field: string): WailsSchemaScope {
	return enumToWails<UserDataSchemaScope, WailsSchemaScope>(scope, UserDataSchemaScope, field);
}

function schemaFromWails(value: WailsSchema, field: string): UserDataSchema {
	const schema = recordFromWails({ ...value });

	schema.scope = enumFromWails(schema.scope, UserDataSchemaScope, `${field}.scope`);

	if (schema.definition === null || schema.definition === undefined) {
		delete schema.definition;
	} else {
		schema.definition = jsonObjectFromWails(schema.definition, `${field}.definition`);
	}

	return fromWails<UserDataSchema>(schema);
}

function schemaToWails(value: UserDataSchema, field: string): WailsSchema {
	const schema = { ...value } as WailsRecord;

	schema.scope = schemaScopeToWails(value.scope, `${field}.scope`);

	if (value.definition !== undefined) {
		schema.definition = toWails(value.definition);
	}

	return toWails<WailsSchema>(schema);
}

function documentFromWails(value: WailsDocument, field: string): UserDataDocument {
	const document = recordFromWails({ ...value });

	document.scope = enumFromWails(document.scope, UserDataSchemaScope, `${field}.scope`);

	document.data = jsonObjectFromWails(document.data, `${field}.data`);

	return fromWails<UserDataDocument>(document);
}

function userFromWails(value: WailsUser): UserDataUser {
	return fromWails<UserDataUser>(value);
}

/**
 * Wails implementation of the application-facing generic user-data API.
 *
 * Wails already converts ordinary strings, booleans, arrays, and plain
 * objects. This bridge projects only enum leaves and raw JSON object fields.
 * It does not parse or convert timestamp strings into Date instances.
 */
export class UserDataAppAPI implements IUserDataAppAPI {
	async getUser(userID?: string): Promise<UserDataUser> {
		const request: WailsGetUserRequest = {};

		if (userID !== undefined) {
			request.userId = userID;
		}

		const response = responseFromWails(await GetUser(request), 'GetUser');

		return userFromWails(bodyFromWails(response.Body, 'GetUser.Body'));
	}

	async getUsers(): Promise<UserDataUser[]> {
		const request: WailsGetUsersRequest = {};
		const response = responseFromWails(await GetUsers(request), 'GetUsers');

		return listFromWails(response.Body).map(b => {
			return userFromWails(b);
		});
	}

	async putUser(user: UserDataUser): Promise<void> {
		const request: WailsPutUserRequest = {
			Body: toWails<WailsPutUserRequest['Body']>(user),
		};

		await PutUser(request);
	}

	async registerSchema(appID: string, schema: UserDataSchema): Promise<void> {
		const request: WailsRegisterSchemaRequest = {
			appId: appID,
			Body: schemaToWails(schema, 'RegisterSchema.Body'),
		};

		await RegisterSchema(request);
	}

	async getSchemas(appID: string): Promise<UserDataSchema[]> {
		const request: WailsGetSchemasRequest = {
			appId: appID,
		};

		const response = responseFromWails(await GetSchemas(request), 'GetSchemas');

		return listFromWails(response.Body).map((schema, index) => {
			return schemaFromWails(schema, `GetSchemas.Body[${index}]`);
		});
	}

	async putDocument(args: PutUserDataDocumentArgs): Promise<void> {
		const request: WailsPutDocumentRequest = {
			appId: args.appID,
			schemaName: args.schemaName,
			userId: args.userID,
			documentId: args.documentID,
			Body: toWails<WailsPutDocumentRequest['Body']>(args.data),
		};

		await PutDocument(request);
	}

	async getDocument(args: GetUserDataDocumentArgs): Promise<UserDataDocument | undefined> {
		const request: WailsGetDocumentRequest = {
			appId: args.appID,
			schemaName: args.schemaName,
			userId: args.userID,
			documentId: args.documentID,
		};

		const response = responseFromWails(await GetDocument(request), 'GetDocument');

		if (response.Body === null) {
			return undefined;
		}

		return documentFromWails(response.Body, 'GetDocument.Body');
	}

	async getDocuments(args: GetUserDataDocumentsArgs): Promise<UserDataDocument[]> {
		const request: WailsGetDocumentsRequest = {
			appId: args.appID,
		};

		if (args.schemaName !== undefined) {
			request.schemaName = args.schemaName;
		}

		if (args.userID !== undefined) {
			request.userId = args.userID;
		}

		if (args.scope !== undefined) {
			request.scope = schemaScopeToWails(args.scope, 'GetDocuments.scope');
		}

		const response = responseFromWails(await GetDocuments(request), 'GetDocuments');

		return listFromWails(response.Body).map((document, index) => {
			return documentFromWails(document, `GetDocuments.Body[${index}]`);
		});
	}

	async deleteDocument(args: DeleteUserDataDocumentArgs): Promise<void> {
		const request: WailsDeleteDocumentRequest = {
			appId: args.appID,
			schemaName: args.schemaName,
			userId: args.userID,
			documentId: args.documentID,
		};

		await DeleteDocument(request);
	}
}
