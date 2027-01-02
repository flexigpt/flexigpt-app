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

/**
 * One shell command paired with standard-input text.
 *
 * The backend writes stdin to the command's standard input. Callers that use
 * JSON stdin must serialize the JSON object themselves. The SDK forwards the
 * string unchanged and does not parse it.
 */
/** @public */
export interface ShellCommandWithStdin {
	command: string;
	stdin: string;
}

export interface ShellCommandArgs {
	/**
	 * Commands that do not require explicit standard input.
	 */
	commands?: string[];

	/**
	 * Commands paired with explicit standard input.
	 */
	commandsWithStdin?: ShellCommandWithStdin[];

	/**
	 * Working directory for command execution.
	 */
	workDir?: string;

	/**
	 * Environment variables added to the command environment.
	 */
	env?: Record<string, string>;

	/**
	 * Shell implementation selected for command execution.
	 */
	shell?: ShellName;

	/**
	 * Requests parallel execution when supported by the backend.
	 */
	executeParallel?: boolean;

	/**
	 * Optional backend session identifier used to group command execution.
	 */
	sessionID?: string;
}

export interface ShellCommandOut {
	sessionID?: string;
	workDir?: string;
	results?: ShellCommandExecResult[];
}
