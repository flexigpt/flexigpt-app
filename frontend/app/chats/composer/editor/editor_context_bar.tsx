import { LuArrowRight } from 'react-icons/lu';

import { Link } from 'react-router';

import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import { WorkflowBindingTargetFamily } from '@/appsdk/sessions/spec/workflow_base';
import type { SessionModelPreferencesController } from '@/appsdk/sessions/hooks/use_session_model_preferences';
import type { WorkflowSessionDraft } from '@/appsdk/sessions/components/workflowcomposer/hooks/use_workflow_draft';
import {
	ComposerSettingsButton,
	SessionModelControls,
} from '@/appsdk/sessions/components/modelcomposer/session_model_controls';
import { AgentSelector } from '@/appsdk/sessions/components/workflowcomposer/agent_selector';
import { WorkflowSelector } from '@/appsdk/sessions/components/workflowcomposer/workflows_bottom_bar_chip';

interface ContextBarProps {
	context: SessionModelPreferencesController;
	workflowDraft: WorkflowSessionDraft;
	sessionID?: SessionID;
	onOpenWorkflowSettings: () => void;
	onOpenModelSettings: () => void;
	workflowSelectionDisabled?: boolean;
}

export function ContextBar({
	context,
	workflowDraft,
	sessionID,
	onOpenWorkflowSettings,
	onOpenModelSettings,
	workflowSelectionDisabled = false,
}: ContextBarProps) {
	const hasAgentBinding =
		workflowDraft.entry?.bindings.some(binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent) ?? false;

	return (
		<div className="bg-base-200 mx-1 flex min-w-0 items-center justify-center gap-1 overflow-x-auto p-1 xl:mx-2">
			<div className="flex min-w-0 items-center gap-1">
				<ComposerSettingsButton
					label="Workflow settings"
					disabled={workflowSelectionDisabled}
					onClick={onOpenWorkflowSettings}
				/>

				<div className="min-w-0">
					<WorkflowSelector draft={workflowDraft} disabled={workflowSelectionDisabled} />
				</div>
			</div>

			{hasAgentBinding ? (
				<div className="min-w-0">
					<AgentSelector
						draft={workflowDraft}
						sessionID={sessionID}
						disabled={workflowSelectionDisabled}
						manageAction={
							<Link to="/agents" className="btn btn-ghost btn-xs rounded-lg">
								Create/Manage
								<LuArrowRight size={12} />
							</Link>
						}
					/>
				</div>
			) : null}

			<SessionModelControls
				context={context}
				onOpenModelSettings={onOpenModelSettings}
				settingsDisabled={workflowSelectionDisabled}
				className="grow justify-end"
			/>
		</div>
	);
}
