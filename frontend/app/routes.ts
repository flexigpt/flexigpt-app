/* oxlint-disable no-restricted-exports */
import type { RouteConfig } from '@react-router/dev/routes';
import { index, route } from '@react-router/dev/routes';

export default [
	index('./home/page.tsx'),
	route('chats', './chats/page.tsx'),
	route('agents', './agents/page.tsx'),
	route('mcpservers', './mcpservers/page.tsx'),
	route('tools', './tools/page.tsx'),
	route('skills', './skills/page.tsx'),
	route('workspaces', './workspaces/page.tsx'),
	route('models', './models/page.tsx'),
	route('docs', './docs/page.tsx'),
	route('diagrams', './diagrams/page.tsx'),
	route('codereviews', './codereviews/page.tsx'),
] satisfies RouteConfig;
