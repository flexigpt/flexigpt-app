import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { TextMaterialization } from '@/appsdk/contexts/spec/text';
import { TextInsert } from '@/appsdk/contexts/spec/text';

import { enumFromWails, fromWails } from '@/apis/apiutils/transport';
import { MaterializeText } from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/textstorewrapper';

export async function materializeText(text: ArtifactRef): Promise<TextMaterialization> {
	const materialization = fromWails<TextMaterialization>(
		await MaterializeText(text as Parameters<typeof MaterializeText>[0])
	);
	enumFromWails(materialization.insert, TextInsert, 'MaterializeText.insert');
	return materialization;
}
