import type { MarkdownPlugin } from '@/appsdk/app/components/markdown/core/contracts';
import { hostAppAPI } from '@/appsdk/app/spec/appapi';

export const hostLinksPlugin: MarkdownPlugin = {
	name: 'host-links',

	openExternalURL: href => Promise.resolve(hostAppAPI.openExternalURL(href)),
};
