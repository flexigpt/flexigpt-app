import type {
	ManagedModelCreateRequest as WailsManagedModelCreateRequest,
	ManagedModelReplaceRequest as WailsManagedModelReplaceRequest,
	ManagedProviderCreateRequest as WailsManagedProviderCreateRequest,
	ManagedProviderReplaceRequest as WailsManagedProviderReplaceRequest,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/model/models';
import { toWails } from '@/apis/apiutils/transport';

import type {
	ManagedModelCreateRequest,
	ManagedModelReplaceRequest,
	ManagedProviderCreateRequest,
	ManagedProviderReplaceRequest,
} from '@/appsdk/spec/models/model';

export function managedProviderCreateRequestToWails(
	request: ManagedProviderCreateRequest
): WailsManagedProviderCreateRequest {
	return toWails<WailsManagedProviderCreateRequest>(request);
}

export function managedProviderReplaceRequestToWails(
	request: ManagedProviderReplaceRequest
): WailsManagedProviderReplaceRequest {
	return toWails<WailsManagedProviderReplaceRequest>(request);
}

export function managedModelCreateRequestToWails(request: ManagedModelCreateRequest): WailsManagedModelCreateRequest {
	return toWails<WailsManagedModelCreateRequest>(request);
}

export function managedModelReplaceRequestToWails(
	request: ManagedModelReplaceRequest
): WailsManagedModelReplaceRequest {
	return toWails<WailsManagedModelReplaceRequest>(request);
}
