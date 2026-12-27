import type { ArtifactRef, CapabilityTarget } from '@/appsdk/spec/artifacts/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/spec/artifacts/plugin';
import { CapabilityTargetForm } from '@/appsdk/spec/artifacts/artifact';

export function toolIdentityKey(target: CapabilityTarget): string {
	if (target.form === CapabilityTargetForm.Artifact) {
		if (!target.artifact) {
			throw new Error(`Artifact target ${target.name} has no Artifact reference.`);
		}

		return JSON.stringify(['artifact', target.artifact.rootID, target.artifact.artifactID, target.type, target.name]);
	}

	return JSON.stringify([
		'direct',
		target.providerIdentity ?? '',
		target.providerLocalID ?? '',
		target.type,
		target.name,
	]);
}

export function toolPluginRef(plugin: PluginListItem | PluginView): ArtifactRef {
	if ('ref' in plugin) {
		return plugin.ref;
	}

	return {
		rootID: plugin.artifact.rootID,
		artifactID: plugin.artifact.id,
	};
}

/** Formats provider-facing tool names, not mapped target identifiers. */
export function getPrettyToolName(name: string): string {
	if (!name) {
		return 'Tool';
	}
	let base = name;
	if (base.includes('/')) {
		base = base.split('/').at(-1) || base;
	}
	if (base.includes('@')) {
		base = base.split('@')[0] || base;
	}
	return base.replaceAll(/[-_]/g, ' ');
}
