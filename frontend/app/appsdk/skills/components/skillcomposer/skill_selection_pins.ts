import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { SessionArtifactSelection } from '@/appsdk/sessions/spec/base_core';

export interface SkillSelectionPinSnapshot {
	enabled: SessionArtifactSelection[];
	active: SessionArtifactSelection[];
}

function key(ref: ArtifactRef): string {
	return `${ref.rootID}:${ref.artifactID}`;
}

export class SkillSelectionPins {
	private readonly enabled = new Map<string, SessionArtifactSelection>();
	private readonly active = new Map<string, SessionArtifactSelection>();

	restore(snapshot: SkillSelectionPinSnapshot): void {
		this.enabled.clear();
		this.active.clear();

		for (const selection of snapshot.enabled) {
			this.enabled.set(key(selection), structuredClone(selection));
		}
		for (const selection of snapshot.active) {
			this.active.set(key(selection), structuredClone(selection));
		}
	}

	capture(): SkillSelectionPinSnapshot {
		return {
			enabled: structuredClone([...this.enabled.values()]),
			active: structuredClone([...this.active.values()]),
		};
	}

	retain(enabledRefs: readonly ArtifactRef[], activeRefs: readonly ArtifactRef[]): void {
		const enabledKeys = new Set(
			enabledRefs.map(r => {
				return key(r);
			})
		);
		const activeKeys = new Set(
			activeRefs.map(r => {
				return key(r);
			})
		);

		for (const selectionKey of this.enabled.keys()) {
			if (!enabledKeys.has(selectionKey)) {
				this.enabled.delete(selectionKey);
			}
		}
		for (const selectionKey of this.active.keys()) {
			if (!activeKeys.has(selectionKey)) {
				this.active.delete(selectionKey);
			}
		}
	}

	hasEnabled(ref: ArtifactRef): boolean {
		return this.enabled.has(key(ref));
	}

	hasActive(ref: ArtifactRef): boolean {
		return this.active.has(key(ref));
	}

	enabledSelection(ref: ArtifactRef, fallback: SessionArtifactSelection): SessionArtifactSelection {
		return structuredClone(this.enabled.get(key(ref)) ?? fallback);
	}

	activeSelection(ref: ArtifactRef, fallback: SessionArtifactSelection): SessionArtifactSelection {
		return structuredClone(this.active.get(key(ref)) ?? this.enabled.get(key(ref)) ?? fallback);
	}
}
