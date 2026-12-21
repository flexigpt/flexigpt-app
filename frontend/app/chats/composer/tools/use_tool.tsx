import { useCallback } from 'react';

import { useAsyncResource } from '@/hooks/use_async_resource';

import type { UIToolCatalogEntry } from '@/appsdk/tools/ui_tool';
import { toolAppAPI } from '@/appsdk/app/appapi';
import { toolManagementPageAPI } from '@/managementsdk/app/managementpageapi';

export function useTools() {
	const load = useCallback(async (_signal: AbortSignal): Promise<UIToolCatalogEntry[]> => {
		return toolAppAPI.listComposerSelectableTools();
	}, []);

	const resource = useAsyncResource(load, {
		initialData: [] as UIToolCatalogEntry[],
	});

	const refresh = useCallback(() => {
		void toolManagementPageAPI.refreshToolCatalog();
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
