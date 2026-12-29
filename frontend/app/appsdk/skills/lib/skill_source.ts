import type { SkillDocumentInput } from '@/appsdk/skills/spec/skill';

/**
 * Produces the canonical source representation used for managed Skills and
 * read-only source inspection. JSON scalar encoding is valid YAML and avoids
 * interpolation or lossy formatting of frontmatter values.
 */
export function encodeSkillDocument(document: SkillDocumentInput): number[] {
	const frontmatter: Record<string, unknown> = {
		...document.rawFrontmatter,
		name: document.name,
		description: document.description,
		insert: document.insert,
		displayName: document.displayName,
		tags: document.tags?.length ? document.tags : undefined,
		arguments: document.arguments?.length ? document.arguments : undefined,
	};

	const lines = ['---'];

	for (const [key, value] of Object.entries(frontmatter)) {
		if (value === undefined) {
			continue;
		}

		lines.push(`${JSON.stringify(key)}: ${JSON.stringify(value)}`);
	}

	lines.push('---', '', document.markdownBody.trim(), '');

	return [...new TextEncoder().encode(lines.join('\n'))];
}

export function canonicalSkillSource(document: SkillDocumentInput): string {
	return new TextDecoder().decode(new Uint8Array(encodeSkillDocument(document)));
}
