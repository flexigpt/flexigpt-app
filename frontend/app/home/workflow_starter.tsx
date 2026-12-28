import type { ReactNode } from 'react';
import { LuCircleCheck, LuCode, LuTriangleAlert } from 'react-icons/lu';

export interface WorkflowStarter {
	title: string;
	description: string;
	workflowID: string;
	agentName: string;
	icon: ReactNode;
}

/**
 * These names are stable built-in Agent logical names. Their local Artifact
 * refs are resolved at runtime from the Agent catalog, so home cards do not
 * depend on generated or installation-specific Artifact IDs.
 */
export const workflowStarters: WorkflowStarter[] = [
	{
		title: 'Develop a Feature',
		description: 'Plan, implement, and verify a focused change using the repository or files you provide.',
		workflowID: 'develop-feature',
		agentName: 'spec-driven-dev',
		icon: <LuCode size={24} />,
	},
	{
		title: 'Review Code',
		description: 'Review a diff, changed files, or repository area for correctness, risk, and missing tests.',
		workflowID: 'code-review',
		agentName: 'reviewing-code',
		icon: <LuCircleCheck size={24} />,
	},
	{
		title: 'Investigate a Bug',
		description: 'Work from logs, errors, tests, code, and configuration to find the likely cause and next steps.',
		workflowID: 'bug-investigation',
		agentName: 'bug-investigator',
		icon: <LuTriangleAlert size={24} />,
	},
];
