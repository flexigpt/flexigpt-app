import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

export function artifactRefKey(ref: ArtifactRef): string {
	return `${ref.rootID}:${ref.artifactID}`;
}

function isArtifactRef(ref: unknown): ref is ArtifactRef {
	if (ref === null || typeof ref !== 'object') {
		return false;
	}
	const value = ref as Partial<ArtifactRef>;
	return (
		typeof value.rootID === 'string' &&
		value.rootID.trim().length > 0 &&
		typeof value.artifactID === 'string' &&
		value.artifactID.trim().length > 0
	);
}

export function dedupeArtifactRefs(refs: ArtifactRef[] | null | undefined): ArtifactRef[] {
	const seen = new Set<string>();
	const out: ArtifactRef[] = [];
	for (const r of refs ?? []) {
		if (!isArtifactRef(r)) {
			continue;
		}
		const key = artifactRefKey(r);
		if (!seen.has(key)) {
			seen.add(key);
			out.push({ rootID: r.rootID, artifactID: r.artifactID });
		}
	}
	return out;
}

export function sameArtifactRef(left: ArtifactRef | undefined, right: ArtifactRef | undefined): boolean {
	return left?.rootID === right?.rootID && left?.artifactID === right?.artifactID;
}
