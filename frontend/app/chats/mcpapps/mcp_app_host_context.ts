// Build the host context returned to the App view in response to `ui/initialize` or `initialize`.
enum MCPAppHostTheme {
	Light = 'light',
	Dark = 'dark',
}

enum MCPAppHostDisplayMode {
	Inline = 'inline',
}

enum MCPAppHostPlatform {
	Desktop = 'desktop',
}

interface MCPAppHostServerCapabilities {
	listChanged?: boolean;
}

interface MCPAppHostSandboxCapabilities {
	permissions?: Record<string, unknown>;
	csp?: Record<string, unknown>;
}

interface MCPAppHostCapabilities {
	openLinks?: Record<string, never>;
	serverTools?: MCPAppHostServerCapabilities;
	serverResources?: MCPAppHostServerCapabilities;
	sandbox?: MCPAppHostSandboxCapabilities;
}

interface MCPAppHostInfo {
	name: string;
	version: string;
	platform: MCPAppHostPlatform;
}

interface MCPAppContainerDimensions {
	width?: number;
	height?: number;
	maxWidth?: number;
	maxHeight?: number;
}

interface MCPAppHostContext {
	theme: MCPAppHostTheme;
	displayMode: MCPAppHostDisplayMode;
	availableDisplayModes: MCPAppHostDisplayMode[];
	locale?: string;
	timeZone?: string;
	userAgent?: string;
	platform: MCPAppHostPlatform;
	containerDimensions?: MCPAppContainerDimensions;
}

export interface MCPAppInitializeResult {
	protocolVersion: '2026-01-26';
	hostCapabilities: MCPAppHostCapabilities;
	hostInfo: MCPAppHostInfo;
	hostContext: MCPAppHostContext;
}

function getPreferredTheme(): MCPAppHostTheme {
	if (typeof document !== 'undefined') {
		const computedScheme = document.defaultView
			?.getComputedStyle(document.documentElement)
			.colorScheme.trim()
			.toLowerCase();
		if (computedScheme === 'dark') {
			return MCPAppHostTheme.Dark;
		}
		if (computedScheme === 'light') {
			return MCPAppHostTheme.Light;
		}

		const attr = document.documentElement.dataset.theme;
		if (attr && /dark/i.test(attr)) {
			return MCPAppHostTheme.Dark;
		}
		if (attr && /light/i.test(attr)) {
			return MCPAppHostTheme.Light;
		}
	}
	if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
		return MCPAppHostTheme.Dark;
	}
	return MCPAppHostTheme.Light;
}

export function buildMCPAppHostContext(opts?: {
	width?: number;
	height?: number;
	allowToolCalls?: boolean;
}): MCPAppInitializeResult {
	const theme = getPreferredTheme();
	return {
		protocolVersion: '2026-01-26',
		hostCapabilities: {
			openLinks: {},
			serverResources: {},
			serverTools: opts?.allowToolCalls ? {} : undefined,
			sandbox: {},
		},
		hostInfo: {
			name: 'FlexiGPT',
			version: 'dev',
			platform: MCPAppHostPlatform.Desktop,
		},
		hostContext: {
			theme,
			displayMode: MCPAppHostDisplayMode.Inline,
			availableDisplayModes: [MCPAppHostDisplayMode.Inline],
			locale: navigator.language,
			timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			userAgent: 'FlexiGPT/dev',
			platform: MCPAppHostPlatform.Desktop,
			containerDimensions: {
				width: opts?.width,
				height: opts?.height,
			},
		},
	};
}
