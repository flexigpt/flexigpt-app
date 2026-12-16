import { enumFromWails, fromWails } from '@/apis/wailsapi/transport';
import { MaterializeText } from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/textstorewrapper';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { ITextStoreAPI } from '@/appsdk/contexts/old_context_app_interface';
import type { TextMaterialization } from '@/appsdk/contexts/text';
import { TextInsert } from '@/appsdk/contexts/text';

export class WailsTextStoreAPI implements ITextStoreAPI {
	async materializeText(text: ArtifactRef): Promise<TextMaterialization> {
		const materialization = fromWails<TextMaterialization>(
			await MaterializeText(text as Parameters<typeof MaterializeText>[0])
		);
		enumFromWails(materialization.insert, TextInsert, 'MaterializeText.insert');
		return materialization;
	}
}
