import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';
import { createPortableYAMLSource } from '@/appsdk/artifacts/lib/shareable_source';

interface YAMLArtifactSourceProps<T> {
	label: string;
	fileName: string;
	load: () => Promise<T>;
	note?: string;
}

export function YAMLArtifactSource<T>({ label, fileName, load, note }: YAMLArtifactSourceProps<T>) {
	return (
		<ViewArtifactSource
			label={label}
			load={async () => {
				const data = await load();

				return createPortableYAMLSource(data, fileName);
			}}
			note={note}
		/>
	);
}
