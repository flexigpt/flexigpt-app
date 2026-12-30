import { useCallback } from 'react';

import { toolAppAPI } from '@/appsdk/app/spec/appapi';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';

import type { UIToolCatalogEntry } from '@/appsdk/tools/spec/ui_tool';

export function useTools() {
	const load = useCallback(async (_signal: AbortSignal): Promise<UIToolCatalogEntry[]> => {
		return toolAppAPI.listComposerSelectableTools();
	}, []);

	const resource = useAsyncResource(load, {
		initialData: [] as UIToolCatalogEntry[],
	});

	const refresh = useCallback(async () => {
		await toolAppAPI.listComposerSelectableTools(true);
		return resource.reloadOrThrow();
	}, [resource]);

	return {
		data: resource.data,
		error: resource.error,
		loading: resource.isLoading,
		isRefreshing: resource.isRefreshing,
		hasResolved: resource.hasResolved,
		ready: (resource.hasResolved && !resource.isLoading && !resource.isRefreshing && !resource.error) satisfies boolean,
		refresh,
	};
}

export type ToolCatalogState = ReturnType<typeof useTools>;
