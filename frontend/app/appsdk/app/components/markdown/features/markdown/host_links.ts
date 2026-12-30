import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import type { MarkdownPlugin } from '@/appsdk/app/components/markdown/core/contracts';

export const hostLinksPlugin: MarkdownPlugin = {
	name: 'host-links',

	openExternalURL: href => Promise.resolve(hostAppAPI.openExternalURL(href)),
};
