import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { MarkdownTable } from '@/appsdk/app/components/markdown_v2/features/tables/markdown_table';

export const tablesPlugin: MarkdownPlugin = {
	name: 'tables',

	components: {
		table: MarkdownTable,
	},
};
