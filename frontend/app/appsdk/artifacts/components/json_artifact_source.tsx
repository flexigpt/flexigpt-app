import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';

interface JSONArtifactSourceProps<T> {
	label: string;
	fileName: string;
	load: () => Promise<T>;
	note?: string;
}

export function JSONArtifactSource<T>({ label, fileName, load, note }: JSONArtifactSourceProps<T>) {
	return (
		<ViewArtifactSource
			label={label}
			load={async () => {
				const data = await load();
				return {
					data,
					text: `${JSON.stringify(data, null, 2)}\n`,
					fileName,
					extension: 'json',
				};
			}}
			note={note}
		/>
	);
}
