const DEFAULT_MAX_PAGES = 1_000;

export async function collectAllPages<T>(
	fetchPage: (pageToken: string | undefined) => Promise<{ items: T[]; nextPageToken?: string }>,
	maxPages = DEFAULT_MAX_PAGES
): Promise<T[]> {
	if (!Number.isInteger(maxPages) || maxPages <= 0) {
		throw new RangeError('maxPages must be a positive integer.');
	}

	const items: T[] = [];
	const seenTokens = new Set<string>();
	let pageToken: string | undefined;

	for (let page = 0; page < maxPages; page += 1) {
		const result = await fetchPage(pageToken);
		items.push(...result.items);

		const nextPageToken = result.nextPageToken;
		if (!nextPageToken) {
			return items;
		}

		if (seenTokens.has(nextPageToken)) {
			throw new Error('Pagination response repeated a page token.');
		}

		seenTokens.add(nextPageToken);
		pageToken = nextPageToken;
	}

	throw new Error(`Pagination exceeded the ${maxPages}-page safety limit.`);
}
