import type { JSONObject } from '@/appsdk/app/lib/jsonschema';

/**
 * Storage scope selected when an application registers a document schema.
 */
export enum UserDataSchemaScope {
	App = 'app',
	User = 'user',
}

/**
 * One local user profile known to the host.
 *
 * Omitting a user ID in a supported operation selects the backend's built-in
 * default user.
 */
export interface UserDataUser {
	id: string;
	name: string;
}

/**
 * An application-owned document schema.
 *
 * The backend uses the schema name and scope to select storage. Definition is
 * optional application-owned raw JSON metadata. The backend stores it but does
 * not interpret or validate its fields.
 */
export interface UserDataSchema {
	name: string;
	scope: UserDataSchemaScope;
	createOnly?: boolean;
	definition?: JSONObject;
}

/**
 * One stored application document.
 *
 * Data is raw JSON. Nested values, including timestamps, remain JSON values.
 * The SDK does not parse timestamp strings into Date instances.
 */
export interface UserDataDocument {
	appID: string;
	schemaName: string;
	scope: UserDataSchemaScope;
	userID?: string;
	documentID: string;
	data: JSONObject;
}

/**
 * Arguments for replacing or creating one document.
 *
 * The registered schema determines the storage scope. The caller does not
 * choose the physical directory or scope for this operation.
 */
export interface PutUserDataDocumentArgs {
	appID: string;
	schemaName: string;
	userID?: string;
	documentID?: string;
	data: JSONObject;
}

/**
 * Arguments for retrieving one document.
 *
 * Omitting documentID selects the backend singleton document ID.
 */
export interface GetUserDataDocumentArgs {
	appID: string;
	schemaName: string;
	userID?: string;
	documentID?: string;
}

/**
 * Arguments for retrieving documents from one application.
 *
 * When schemaName is present, the registered schema determines the scope.
 * When schemaName is absent, an omitted scope defaults to user scope.
 */
export interface GetUserDataDocumentsArgs {
	appID: string;
	schemaName?: string;
	userID?: string;
	scope?: UserDataSchemaScope;
}

/**
 * Arguments for deleting one mutable document.
 *
 * Create-only schemas reject deletion on the backend.
 */
export interface DeleteUserDataDocumentArgs {
	appID: string;
	schemaName: string;
	userID?: string;
	documentID?: string;
}
