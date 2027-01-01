import { useEffect } from 'react';
import { LuExternalLink, LuRefreshCw } from 'react-icons/lu';

import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { CopyButton } from '@/appsdk/app/components/patterns/copy_button';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { ReviewCLI } from '@/codereviews/integration/review_commands';
import { useReviewIntegrations } from '@/codereviews/integration/review_integrations';

const CLI_SETUP: Record<
	ReviewCLI,
	{
		label: string;
		documentation: string;
		login?: string;
	}
> = {
	git: {
		label: 'Git',
		documentation: 'https://git-scm.com/downloads',
	},
	gh: {
		label: 'GitHub CLI',
		documentation: 'https://cli.github.com/',
		login: 'gh auth login',
	},
	glab: {
		label: 'GitLab CLI',
		documentation: 'https://docs.gitlab.com/cli/',
		login: 'glab auth login',
	},
};

export function ReviewIntegrations({ host = 'gitlab.com' }: { host?: string }) {
	const { statuses, loading, checked, refresh } = useReviewIntegrations(host);

	useEffect(() => {
		if (!checked && !loading) {
			void refresh();
		}
	}, [checked, loading, refresh]);

	return (
		<section className="border-base-content/10 bg-base-100 space-y-2 rounded-xl border p-3">
			<header className="flex items-center justify-between gap-2">
				<h2 className="text-xs font-medium">Integrations</h2>

				<button
					type="button"
					className="btn btn-ghost btn-xs rounded-lg"
					disabled={loading}
					onClick={() => {
						void refresh();
					}}
				>
					<LuRefreshCw size={13} className={loading ? 'animate-spin' : undefined} />
					Refresh
				</button>
			</header>

			{loading && !checked ? (
				<output className="text-base-content/60 block text-xs">Checking local integrations...</output>
			) : null}

			{statuses.map(status => {
				const setup = CLI_SETUP[status.cli];
				const ready = status.installed && status.authenticated !== false;

				const login =
					status.cli === 'glab' && host !== 'gitlab.com' ? `glab auth login --hostname ${host}` : setup.login;

				return (
					<div key={status.cli} className="border-base-content/10 border-t pt-2">
						<div className="flex flex-wrap items-center gap-2 text-xs">
							<span className="min-w-0 flex-1 font-medium" title={status.version}>
								{setup.label}
							</span>

							<StatusBadge tone={ready ? 'success' : 'warning'}>
								{ready ? 'Available' : status.installed ? 'Check authentication' : 'Unavailable'}
							</StatusBadge>

							{!ready ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									onClick={() => {
										void hostAppAPI.openExternalURL(setup.documentation);
									}}
								>
									Setup
									<LuExternalLink size={12} />
								</button>
							) : null}
						</div>

						{status.installed && status.authenticated === false && login ? (
							<div className="bg-base-200 mt-1 flex min-w-0 items-center gap-2 rounded-lg px-2 py-1">
								<code className="min-w-0 flex-1 truncate text-xs">{login}</code>

								<CopyButton
									size={12}
									value={login}
									className="btn btn-ghost btn-xs"
									aria-label="Copy login instruction"
								/>
							</div>
						) : null}
					</div>
				);
			})}

			<p className="text-base-content/60 text-[11px]">
				Authentication stays in your CLI. Review instructions and AI requests do not receive CLI credentials.
			</p>
		</section>
	);
}
