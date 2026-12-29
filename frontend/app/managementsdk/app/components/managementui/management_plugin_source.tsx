import type { PluginView } from '@/appsdk/artifacts/spec/plugin';
import { YAMLArtifactSource } from '@/appsdk/artifacts/components/yaml_artifact_source';
import { portableSourceFileName, shareableSourceDocument } from '@/appsdk/artifacts/lib/shareable_source';

interface ManagementPluginSourceProps {
	label: string;
	pluginName: string;
	load: () => Promise<PluginView>;
	note?: string;
}

/**
 * Renders a Plugin declaration as portable YAML. Runtime state, source
 * metadata, revisions, and resolved Artifact targets are deliberately absent.
 */
export function ManagementPluginSource({
	label,
	pluginName,
	load,
	note = 'This portable Plugin declaration excludes local state, source metadata, revisions, and resolved targets.',
}: ManagementPluginSourceProps) {
	return (
		<YAMLArtifactSource
			label={label}
			fileName={portableSourceFileName(pluginName, 'yaml', 'plugin')}
			load={async () => shareableSourceDocument(await load())}
			note={note}
		/>
	);
}
