import { redactInternalPresentationFields } from '@/lib/user_facing_presentation';

import { CopyButton } from '@/components/copy_button';

import { formatWorkflowCanonicalValue } from '@/chats/workflowsession/workflowsession_presentation';

interface WorkflowValueProps {
	value: unknown;
	label?: string;
}

function valueTypeLabel(value: unknown): string {
	if (value === null) {
		return 'Null';
	}
	if (Array.isArray(value)) {
		return 'Array';
	}

	switch (typeof value) {
		case 'string':
			return 'Text';
		case 'number':
			return 'Number';
		case 'boolean':
			return 'Boolean';
		case 'object':
			return 'Object';
		default:
			return 'Omitted';
	}
}

export function WorkflowValue({ value, label = 'Value' }: WorkflowValueProps) {
	const presentationValue = redactInternalPresentationFields(value);
	const text = formatWorkflowCanonicalValue(presentationValue);

	return (
		<section className="border-base-content/10 bg-base-100 rounded-xl border p-2">
			<div className="flex items-center justify-between gap-2">
				<div className="flex items-center gap-2 text-xs">
					<span className="font-medium">{label}</span>
					<span className="text-base-content/60">{valueTypeLabel(presentationValue)}</span>
				</div>
				{value !== undefined ? (
					<CopyButton
						value={text}
						size={13}
						className="btn btn-ghost btn-xs rounded-lg"
						aria-label={`Copy ${label.toLocaleLowerCase()}`}
					/>
				) : null}
			</div>
			<pre className="mt-2 max-h-80 overflow-auto text-xs wrap-break-word whitespace-pre-wrap">
				{value === '' ? '""' : text}
			</pre>
		</section>
	);
}
