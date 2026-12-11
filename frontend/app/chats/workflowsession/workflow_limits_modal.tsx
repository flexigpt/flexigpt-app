import type { TurnLimits } from '@/spec/session/base';
import type { WorkflowExecutionBudget, WorkflowSubmissionLimits } from '@/spec/session/workflow';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

interface WorkflowLimitsModalProps {
	isOpen: boolean;
	value?: WorkflowSubmissionLimits;
	onChange: (value?: WorkflowSubmissionLimits) => void;
	onClose: () => void;
}

const TURN_FIELDS: Array<{ field: keyof TurnLimits; label: string }> = [
	{ field: 'maxModelOperations', label: 'Model operations per response' },
	{ field: 'maxToolAttempts', label: 'Tool attempts per response' },
];

const EXECUTION_FIELDS: Array<{
	field: keyof Omit<WorkflowExecutionBudget, 'duration' | 'cleanupDuration' | 'cost'>;
	label: string;
}> = [
	{ field: 'stepExecutions', label: 'Step executions' },
	{ field: 'callAttempts', label: 'Call attempts' },
	{ field: 'workflowDepth', label: 'Workflow depth' },
	{ field: 'concurrency', label: 'Concurrent work' },
	{ field: 'modelTokens', label: 'Model tokens' },
	{ field: 'messageCount', label: 'Messages' },
	{ field: 'messageBytes', label: 'Message bytes' },
	{ field: 'eventCount', label: 'Events' },
	{ field: 'eventBytes', label: 'Event bytes' },
];

export function WorkflowLimitsModal({ isOpen, value, onChange, onClose }: WorkflowLimitsModalProps) {
	if (!isOpen) {
		return null;
	}

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Execution limits"
					description="Optional limits for the next execution. Blank fields retain the applicable backend defaults."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
					<section className="space-y-3" aria-label="Response limits">
						<h2 className="text-sm font-medium">Each response</h2>
						<p className="text-base-content/70 text-xs">
							These limits apply separately to every Base Turn admitted by this submission.
						</p>
						<div className="grid gap-3 sm:grid-cols-2">
							{TURN_FIELDS.map(({ field, label }) => (
								<label key={field} className="block">
									<span className="text-xs">{label}</span>
									<input
										type="number"
										data-disable-chat-shortcuts="true"
										className="input mt-1 w-full rounded-xl"
										value={value?.turn?.[field] ?? ''}
										placeholder="Inherited"
										onChange={event => {
											const raw = event.currentTarget.value;
											onChange({
												...value,
												turn: {
													...value?.turn,
													[field]: raw === '' ? undefined : Number(raw),
												},
											});
										}}
									/>
								</label>
							))}
						</div>
					</section>

					<section className="space-y-3" aria-label="Whole execution limits">
						<h2 className="text-sm font-medium">Whole execution</h2>
						<p className="text-base-content/70 text-xs">
							Execution limits narrow the Workflow budget. The backend applies the declared process constraints.
						</p>
						<div className="grid gap-3 sm:grid-cols-2">
							{EXECUTION_FIELDS.map(({ field, label }) => (
								<label key={field} className="block">
									<span className="text-xs">{label}</span>
									<input
										type="number"
										data-disable-chat-shortcuts="true"
										className="input mt-1 w-full rounded-xl"
										value={value?.execution?.[field] ?? ''}
										placeholder="Inherited"
										onChange={event => {
											const raw = event.currentTarget.value;
											onChange({
												...value,
												execution: {
													...value?.execution,
													[field]: raw === '' ? undefined : Number(raw),
												},
											});
										}}
									/>
								</label>
							))}
							<label className="block">
								<span className="text-xs">Duration</span>
								<input
									type="text"
									data-disable-chat-shortcuts="true"
									className="input mt-1 w-full rounded-xl"
									value={value?.execution?.duration ?? ''}
									placeholder="Inherited, for example 10m"
									onChange={event => {
										onChange({
											...value,
											execution: { ...value?.execution, duration: event.currentTarget.value || undefined },
										});
									}}
								/>
							</label>
							<label className="block">
								<span className="text-xs">Cleanup duration</span>
								<input
									type="text"
									data-disable-chat-shortcuts="true"
									className="input mt-1 w-full rounded-xl"
									value={value?.execution?.cleanupDuration ?? ''}
									placeholder="Inherited, for example 30s"
									onChange={event => {
										onChange({
											...value,
											execution: { ...value?.execution, cleanupDuration: event.currentTarget.value || undefined },
										});
									}}
								/>
							</label>
						</div>
						<div className="grid gap-3 sm:grid-cols-2">
							<label className="block">
								<span className="text-xs">Monetary amount</span>
								<input
									type="number"
									step="any"
									data-disable-chat-shortcuts="true"
									className="input mt-1 w-full rounded-xl"
									value={value?.execution?.cost?.amount ?? ''}
									placeholder="Inherited"
									onChange={event => {
										const raw = event.currentTarget.value;
										onChange({
											...value,
											execution: {
												...value?.execution,
												cost:
													raw === ''
														? undefined
														: { amount: Number(raw), currency: value?.execution?.cost?.currency ?? '' },
											},
										});
									}}
								/>
							</label>
							<label className="block">
								<span className="text-xs">Currency</span>
								<input
									type="text"
									data-disable-chat-shortcuts="true"
									className="input mt-1 w-full rounded-xl"
									value={value?.execution?.cost?.currency ?? ''}
									placeholder="For example USD"
									disabled={value?.execution?.cost === undefined}
									onChange={event => {
										const cost = value?.execution?.cost;
										if (cost) {
											onChange({
												...value,
												execution: { ...value?.execution, cost: { ...cost, currency: event.currentTarget.value } },
											});
										}
									}}
								/>
							</label>
						</div>
						<p className="text-base-content/60 text-xs">Monetary accounting requires the backend’s configured meter.</p>
					</section>
				</div>

				<ModalActions>
					<button
						type="button"
						className="btn btn-ghost rounded-xl"
						onClick={() => {
							onChange(undefined);
						}}
					>
						Restore inherited limits
					</button>
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
