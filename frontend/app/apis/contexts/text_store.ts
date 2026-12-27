import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { TextMaterialization } from '@/appsdk/spec/contexts/text';
import { TextInsert } from '@/appsdk/spec/contexts/text';

import { enumFromWails, fromWails } from '@/apis/apiutils/transport';
import { MaterializeText } from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/textstorewrapper';

export async function materializeText(text: ArtifactRef): Promise<TextMaterialization> {
	const materialization = fromWails<TextMaterialization>(
		await MaterializeText(text as Parameters<typeof MaterializeText>[0])
	);
	enumFromWails(materialization.insert, TextInsert, 'MaterializeText.insert');
	return materialization;
}
