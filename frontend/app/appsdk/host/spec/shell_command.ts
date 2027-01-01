export enum ShellName {
	ShellNameAuto = 'auto',
	ShellNameBash = 'bash',
	ShellNameZsh = 'zsh',
	ShellNameSh = 'sh',
	ShellNameDash = 'dash',
	ShellNameKsh = 'ksh',
	ShellNameFish = 'fish',
	ShellNamePwsh = 'pwsh',
	ShellNamePowershell = 'powershell',
	ShellNameCmd = 'cmd',
}

export interface ShellCommandExecResult {
	command: string;
	workDir: string;
	shell: ShellName;
	shellPath: string;
	exitCode: number;
	timedOut: boolean;
	durationMS: number;
	stdout: string;
	stderr: string;
	stdoutTruncated: boolean;
	stderrTruncated: boolean;
}

export interface ShellCommandArgs {
	commands?: string[];
	workDir?: string;
	env?: Record<string, string>;
	shell?: ShellName;
	executeParallel?: boolean;
	sessionID?: string;
}

export interface ShellCommandOut {
	sessionID?: string;
	workDir?: string;
	results?: ShellCommandExecResult[];
}
