import type { ReactNode } from 'react';
import { memo } from 'react';

import type { MessageContentCardProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { MessageDiffScope } from '@/appsdk/app/components/markdown_v2/features/diff/diff_scope';
import { MessageDiffActions } from '@/appsdk/app/components/markdown_v2/features/diff/message_diff_actions';
import { defaultMarkdownDiffAdapter } from '@/appsdk/app/components/markdown_v2/features/diff/plugin';
import { MessageContentCard, useMarkdownConfig } from '@/appsdk/app/components/markdown_v2/presets/full';

export interface MarkdownMessageProps extends MessageContentCardProps {
	showDiffActions?: boolean;

	/**
	 * Optional additional content within the same diff ownership
	 * scope, such as an application-specific footer.
	 */
	children?: ReactNode;

	diffActionsClassName?: string;
}

/**
 * Full message composition for consumers that do not already own
 * their own MessageDiffScope.
 */
export const MarkdownMessage = memo(function MarkdownMessage({
	showDiffActions = true,
	children,
	diffActionsClassName = 'mt-2 flex justify-center',
	enableMessageDiffs = true,
	...props
}: MarkdownMessageProps) {
	const config = useMarkdownConfig(props.config);

	const enabled = enableMessageDiffs && Boolean(config.diff?.InventoryBridge);
	const ownsDefaultScope = enabled && config.diff === defaultMarkdownDiffAdapter;

	const content = <MessageContentCard {...props} config={config} enableMessageDiffs={enabled} />;

	if (!ownsDefaultScope) {
		return (
			<>
				{content}
				{children}
			</>
		);
	}

	return (
		<MessageDiffScope
			messageID={props.messageID}
			source={props.content}
			isBusy={props.isBusy ?? false}
			pathCache={props.diffPathCache}
			pathCacheReady={props.diffPathCacheReady}
		>
			{content}

			{showDiffActions && !props.isBusy ? (
				<div className={diffActionsClassName}>
					<MessageDiffActions />
				</div>
			) : null}

			{children}
		</MessageDiffScope>
	);
});
