import type { ArtifactSourceHealth } from '@/appsdk/artifacts/spec/artifact';
import { ArtifactSourceHealthStatus } from '@/appsdk/artifacts/spec/artifact';

type SourceHealthAction = 'refresh' | 'relocate' | 'remove';

export interface SourceHealthPresentation {
	tone: 'none' | 'neutral' | 'warning';
	label: string;
	actions: readonly SourceHealthAction[];
}

/**
 * Source health describes the latest physical source observation. It must not
 * be used as a replacement for committed Artifact state.
 */
export function sourceHealthPresentation(health: ArtifactSourceHealth): SourceHealthPresentation {
	switch (health.status) {
		case ArtifactSourceHealthStatus.ArtifactSourceHealthStatusCurrent:
			return {
				tone: 'none',
				label: '',
				actions: [],
			};

		case ArtifactSourceHealthStatus.ArtifactSourceHealthStatusUnknown:
			return {
				tone: 'neutral',
				label: 'Not indexed yet',
				actions: ['refresh'],
			};

		case ArtifactSourceHealthStatus.ArtifactSourceHealthStatusStale:
			return {
				tone: 'warning',
				label: 'Refresh required',
				actions: ['refresh'],
			};

		case ArtifactSourceHealthStatus.ArtifactSourceHealthStatusUnavailable:
			return {
				tone: 'warning',
				label: 'Source unavailable · showing last indexed state',
				actions: ['refresh', 'relocate', 'remove'],
			};

		default:
			return {
				tone: 'neutral',
				label: 'Not indexed yet',
				actions: ['refresh'],
			};
	}
}

export function sourceHealthIsUnavailable(health: ArtifactSourceHealth): boolean {
	return health.status === ArtifactSourceHealthStatus.ArtifactSourceHealthStatusUnavailable;
}
