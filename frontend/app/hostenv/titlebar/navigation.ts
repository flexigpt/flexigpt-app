import type { IconType } from 'react-icons';
import {
	LuBookOpen,
	LuFilePlus,
	LuFolderPlus,
	LuLayers,
	LuMessageSquare,
	LuMessageSquareDiff,
	LuNetwork,
	LuServer,
	LuSlidersHorizontal,
	LuWrench,
} from 'react-icons/lu';

export interface NavigationItem {
	readonly to: string;
	readonly label: string;
	readonly icon: IconType;
}

export interface NavigationGroup {
	readonly id: string;
	readonly items: readonly NavigationItem[];
}

const chatsNavigationItem: NavigationItem = {
	to: '/chats/',
	label: 'Chats',
	icon: LuMessageSquare,
};

const diagramsNavigationItem: NavigationItem = {
	to: '/diagrams/',
	label: 'Diagrams',
	icon: LuNetwork,
};

const codereviewsNavigationItem: NavigationItem = {
	to: '/codereviews/',
	label: 'Code Reviews',
	icon: LuMessageSquareDiff,
};

const secondaryNavigationItems: readonly NavigationItem[] = [
	{ to: '/agents/', label: 'Agents', icon: LuLayers },
	{ to: '/workspaces/', label: 'Workspaces', icon: LuFolderPlus },
	{ to: '/skills/', label: 'Skills', icon: LuFilePlus },
	{ to: '/mcpservers/', label: 'MCPs', icon: LuServer },
	{ to: '/tools/', label: 'Tools', icon: LuWrench },
	{ to: '/models/', label: 'Models', icon: LuSlidersHorizontal },
];

const documentationNavigationItem: NavigationItem = {
	to: '/docs/',
	label: 'Documentation',
	icon: LuBookOpen,
};

export const navigationGroups: readonly NavigationGroup[] = [
	{
		id: 'chats',
		items: [chatsNavigationItem, diagramsNavigationItem, codereviewsNavigationItem],
	},
	{
		id: 'other',
		items: secondaryNavigationItems,
	},
];

const titleBarPages: readonly NavigationItem[] = [
	chatsNavigationItem,
	diagramsNavigationItem,
	codereviewsNavigationItem,
	...secondaryNavigationItems,
	documentationNavigationItem,
];

function matchesPageRoute(pathname: string, route: string): boolean {
	const normalizedPathname = pathname.replace(/\/+$/, '') || '/';
	const normalizedRoute = route.replace(/\/+$/, '') || '/';

	return (
		normalizedPathname === normalizedRoute ||
		(normalizedRoute !== '/' && normalizedPathname.startsWith(`${normalizedRoute}/`))
	);
}

export function getNavigationPage(pathname: string): NavigationItem | undefined {
	return titleBarPages.find(page => matchesPageRoute(pathname, page.to));
}
