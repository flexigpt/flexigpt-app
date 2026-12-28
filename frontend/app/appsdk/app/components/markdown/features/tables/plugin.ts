import type { MarkdownPlugin } from '@/appsdk/app/components/markdown/core/contracts';
import { MarkdownTable } from '@/appsdk/app/components/markdown/features/tables/markdown_table';

export const tablesPlugin: MarkdownPlugin = {
	name: 'tables',

	components: {
		table: MarkdownTable,
	},
};
