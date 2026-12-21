import { ensureMakeID } from '@/lib/uuid_utils';

import type { SessionArtifactPin, SessionArtifactSelection, SessionID } from '@/appsdk/sessions/base_core';
import type { ArtifactSelectionFacts, IIdentityUtilities } from '@/appsdk/utils/identity/identity_utils_interface';

export const identityUtilities: IIdentityUtilities = {
	newSessionID(): SessionID {
		return ensureMakeID();
	},

	newLocalID(): string {
		return ensureMakeID();
	},

	sameArtifact(left, right): boolean {
		return left.rootID === right.rootID && left.artifactID === right.artifactID;
	},

	artifactLocalKey(reference): string {
		return `${encodeURIComponent(reference.rootID)}:${encodeURIComponent(reference.artifactID)}`;
	},

	selectionFromFacts(facts: ArtifactSelectionFacts): SessionArtifactSelection {
		const selection: SessionArtifactSelection = {
			rootID: facts.reference.rootID,
			artifactID: facts.reference.artifactID,
		};
		if (facts.revision !== undefined) {
			selection.expectedRevision = facts.revision;
		}
		if (facts.digest !== undefined) {
			selection.expectedDigest = facts.digest;
		}
		return selection;
	},

	selectionFromPin(pin: SessionArtifactPin): SessionArtifactSelection {
		return {
			rootID: pin.rootID,
			artifactID: pin.artifactID,
			expectedRevision: pin.revision,
			expectedDigest: pin.digest,
		};
	},

	sameSelection(left, right): boolean {
		return (
			left.rootID === right.rootID &&
			left.artifactID === right.artifactID &&
			left.expectedRevision === right.expectedRevision &&
			left.expectedDigest === right.expectedDigest
		);
	},
};
