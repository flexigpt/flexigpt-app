// oxlint-disable max-classes-per-file
import { getErrorMessage } from '@/lib/error_utils';

import type {
	AppRuntimeBinding,
	AppRuntimeDisposalProblem,
	AppRuntimeDisposalReport,
	AppRuntimeInitialization,
	IAppRuntimeInitializer,
	IAppRuntimeLifecycle,
} from '@/appsdk/app/app_lifecycle_interface';
import type { AppRuntimeServices, IAppRuntime } from '@/appsdk/app/app_runtime_interface';
import { AppRuntimeState } from '@/appsdk/app/app_lifecycle_interface';

class AppRuntimeLifecycle implements IAppRuntimeLifecycle {
	private state: AppRuntimeState = AppRuntimeState.Active;
	private disposal?: Promise<AppRuntimeDisposalReport>;
	private readonly listeners = new Set<(state: AppRuntimeState) => void>();

	constructor(
		private readonly services: AppRuntimeServices,
		private readonly releaseLocalResources: () => Promise<void>
	) {}

	getState(): AppRuntimeState {
		return this.state;
	}

	observeState(listener: (state: AppRuntimeState) => void): () => void {
		this.listeners.add(listener);
		listener(this.state);

		return () => {
			this.listeners.delete(listener);
		};
	}

	dispose(): Promise<AppRuntimeDisposalReport> {
		if (this.disposal) {
			return this.disposal;
		}

		this.setState(AppRuntimeState.Disposing);
		const unsettledCommandIDs = this.services.sessions.commands.listUnsettled().map(record => record.commandID);

		this.disposal = (async () => {
			const problems: AppRuntimeDisposalProblem[] = [];
			try {
				await this.releaseLocalResources();
			} catch (error) {
				problems.push({
					code: 'release-local-resources-failed',
					message: getErrorMessage(error, String(error)),
				});
			}
			this.setState(AppRuntimeState.Disposed);

			return {
				unsettledCommandIDs,
				problems,
			};
		})();

		return this.disposal;
	}

	private setState(state: AppRuntimeState): void {
		if (this.state === state) {
			return;
		}

		this.state = state;
		for (const listener of this.listeners) {
			try {
				listener(state);
			} catch {
				// A lifecycle observer failure must not stop state propagation.
			}
		}
	}
}

export class AppRuntimeProvider implements IAppRuntimeInitializer {
	initialize(request: AppRuntimeInitialization): AppRuntimeBinding {
		const runtime: IAppRuntime = {
			context: request.context,
			services: request.services,
		};
		const lifecycle = new AppRuntimeLifecycle(request.services, request.releaseLocalResources);

		return {
			runtime,
			lifecycle,
		};
	}
}
