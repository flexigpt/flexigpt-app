import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';

import type { TurnLimits } from '@/appsdk/sessions/spec/base';
import type { WorkflowExecutionBudget, WorkflowSubmissionLimits } from '@/appsdk/sessions/spec/workflow';

interface WorkflowLimitsModalProps {
	isOpen: boolean;
	value?: WorkflowSubmissionLimits;
	onChange: (value?: WorkflowSubmissionLimits) => void;
	embedded?: boolean;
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

export function WorkflowLimitsModal({ isOpen, value, onChange, embedded = false, onClose }: WorkflowLimitsModalProps) {
	if (!isOpen) {
		return null;
	}

	const resetAction = (
		<button
			type="button"
			className="btn btn-ghost rounded-xl"
			onClick={() => {
				onChange(undefined);
			}}
		>
			Restore inherited limits
		</button>
	);
	const content = (
		<section
			className={
				embedded
					? 'border-base-content/10 bg-base-100 space-y-4 rounded-xl border p-3'
					: 'modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0'
			}
		>
			{embedded ? (
				<div>
					<h2 className="text-sm font-medium">Safety limits</h2>
					<p className="text-base-content/60 mt-1 text-xs">Optional limits for the next run.</p>
				</div>
			) : (
				<ModalHeader
					title="Safety limits"
					description="Optional limits for the next run. Leave fields blank to use the normal limits."
					onClose={onClose}
				/>
			)}

			<div className={embedded ? 'space-y-5' : 'min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6'}>
				<section className="space-y-3" aria-label="Response limits">
					<h2 className="text-sm font-medium">Per response</h2>
					<p className="text-base-content/70 text-xs">These limits apply separately to each response in this run.</p>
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
					<h2 className="text-sm font-medium">Entire run</h2>
					<p className="text-base-content/70 text-xs">Use these only when this run needs stricter limits.</p>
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
								placeholder="Inherited, for example PT10M"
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
								placeholder="Inherited, for example PT30S"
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
					<p className="text-base-content/60 text-xs">Cost limits work only when cost tracking is available.</p>
				</section>
			</div>
			{embedded ? (
				<div className="flex justify-end border-t pt-3">{resetAction}</div>
			) : (
				<ModalActions>
					{resetAction}
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Done
					</button>
				</ModalActions>
			)}
		</section>
	);

	if (embedded) {
		return content;
	}

	return (
		<ModalDialog isOpen onClose={onClose}>
			{content}
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
