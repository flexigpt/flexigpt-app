import type {
	DeleteUserDataDocumentArgs,
	GetUserDataDocumentArgs,
	GetUserDataDocumentsArgs,
	PutUserDataDocumentArgs,
	UserDataDocument,
	UserDataSchema,
	UserDataUser,
} from '@/appsdk/users/spec/user';

/**
 * Application-facing generic local-user and document-storage API.
 *
 * This API hides Wails request and response wrapper objects. It exposes only
 * application-facing values and raw JSON document objects.
 */
export interface IUserDataAppAPI {
	/**
	 * Gets one local user.
	 *
	 * Omitting userID returns the built-in default user.
	 */
	getUser(userID?: string): Promise<UserDataUser>;

	/**
	 * Gets every local user known to the host.
	 */
	getUsers(): Promise<UserDataUser[]>;

	/**
	 * Creates or replaces a non-default local user.
	 *
	 * The backend protects the built-in default user from replacement.
	 */
	putUser(user: UserDataUser): Promise<void>;

	/**
	 * Registers an application-owned schema.
	 *
	 * Repeating an identical registration is idempotent. The application must
	 * already exist in the Settings application registry.
	 */
	registerSchema(appID: string, schema: UserDataSchema): Promise<void>;

	/**
	 * Gets all registered schemas for one application.
	 */
	getSchemas(appID: string): Promise<UserDataSchema[]>;

	/**
	 * Replaces one complete mutable document or creates one document.
	 *
	 * A create-only schema accepts only its first document value.
	 */
	putDocument(args: PutUserDataDocumentArgs): Promise<void>;

	/**
	 * Gets one document.
	 *
	 * Returns undefined when the document does not exist.
	 */
	getDocument(args: GetUserDataDocumentArgs): Promise<UserDataDocument | undefined>;

	/**
	 * Gets documents in one schema or scope.
	 */
	getDocuments(args: GetUserDataDocumentsArgs): Promise<UserDataDocument[]>;

	/**
	 * Deletes one mutable document.
	 *
	 * Deleting an absent mutable document is a successful no-op.
	 */
	deleteDocument(args: DeleteUserDataDocumentArgs): Promise<void>;
}
