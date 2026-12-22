import { describe, expect, it } from 'vitest';

import type { DiffPathFileLike } from '@/components/markdown/diff/diff_path_cache';
import {
	ConversationDiffPathCache,
	DIFF_PATH_CACHE_LIMITS,
	inferInteractiveDiffTargets,
	normalizeDiffTargetPaths,
	normalizeManualDiffTargetPath,
} from '@/components/markdown/diff/diff_path_cache';

import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import { RoleEnum, Status } from '@/appsdk/models/inference';

function message(
	id: string,
	role: RoleEnum,
	uiContent = '',
	extra: Record<string, unknown> = {}
): UIConversationMessage {
	return {
		id,
		createdAt: '2026-01-01T00:00:00.000Z',
		role,
		status: Status.Completed,
		uiContent,
		...extra,
	} as UIConversationMessage;
}

function file(id: string, path: string, kind: DiffPathFileLike['kind'] = 'modify'): DiffPathFileLike {
	return {
		id,
		kind,
		oldPath: kind === 'add' ? '/dev/null' : path,
		newPath: kind === 'delete' ? '/dev/null' : path,
	};
}

function candidatePaths(
	fileLike: DiffPathFileLike,
	snapshot: {
		filePaths: readonly string[];
		directoryPaths: readonly string[];
	}
): string[] {
	return inferInteractiveDiffTargets([fileLike], snapshot).get(fileLike.id)?.candidates ?? [];
}

describe('diff path cache - literal path normalization', () => {
	it('keeps only non-root absolute paths', () => {
		expect(
			normalizeDiffTargetPaths(['/', 'C:\\', '\\\\server\\share', '/workspace/src/file.ts', '/workspace/src/file.ts'])
		).toEqual(['/workspace/src/file.ts']);
	});

	it('accepts only literal absolute manual targets', () => {
		expect(normalizeManualDiffTargetPath('/workspace/src/file.ts')).toBe('/workspace/src/file.ts');
		expect(normalizeManualDiffTargetPath('src/file.ts')).toBe('');
		expect(normalizeManualDiffTargetPath('/workspace/../secret.ts')).toBe('');
		expect(normalizeManualDiffTargetPath('/workspace/*.ts')).toBe('');
		expect(normalizeManualDiffTargetPath('/workspace/\\d+/i')).toBe('');
	});
});

describe('diff path cache - target priority', () => {
	const knownPaths = {
		filePaths: ['/repo/src/file.ts', '/first/src/shared.ts'],
		directoryPaths: ['/repo/src', '/second/src'],
	};

	it('uses an exact absolute file before every lower-priority phase', () => {
		expect(candidatePaths(file('exact-file', '/repo/src/file.ts'), knownPaths)).toEqual(['/repo/src/file.ts']);
	});

	it('grounds absolute existing-file and add-file targets from an exact known directory', () => {
		expect(candidatePaths(file('absolute-patch', '/repo/src/new.ts'), knownPaths)).toEqual(['/repo/src/new.ts']);
		expect(candidatePaths(file('absolute-add', '/repo/src/new.ts', 'add'), knownPaths)).toEqual(['/repo/src/new.ts']);
	});

	it('never suffix-matches an unknown absolute path from another root', () => {
		expect(candidatePaths(file('unknown-absolute', '/other/src/file.ts'), knownPaths)).toEqual([]);
	});

	it('uses a literal relative file suffix before relative directory fallback', () => {
		expect(candidatePaths(file('relative-file', 'src/file.ts'), knownPaths)).toEqual(['/repo/src/file.ts']);
		expect(
			candidatePaths(file('relative-priority', 'src/shared.ts'), {
				filePaths: ['/first/src/shared.ts'],
				directoryPaths: ['/second/src'],
			})
		).toEqual(['/first/src/shared.ts']);
	});

	it('uses all same-priority literal directory candidates when no file suffix exists', () => {
		expect(candidatePaths(file('relative-directory', 'src/new.ts'), knownPaths)).toEqual([
			'/repo/src/new.ts',
			'/first/src/new.ts',
			'/second/src/new.ts',
		]);
	});

	it('keeps ambiguous same-priority suffix candidates and excludes lower-priority directories', () => {
		expect(
			candidatePaths(file('ambiguous-relative', 'src/shared.ts'), {
				filePaths: ['/one/src/shared.ts', '/two/src/shared.ts'],
				directoryPaths: ['/three/src'],
			})
		).toEqual(['/one/src/shared.ts', '/two/src/shared.ts']);
	});

	it('does not extrapolate a bare unknown filename from a directory', () => {
		expect(
			candidatePaths(file('bare-name', 'new.ts'), {
				filePaths: [],
				directoryPaths: ['/repo/src'],
			})
		).toEqual([]);
	});
});

describe('diff path cache - lazy timeline population', () => {
	const timeline = [
		message('user-one', RoleEnum.User, 'First known file: `/repo/older.ts`'),
		message('assistant-one', RoleEnum.Assistant, 'First response'),
		message('user-two', RoleEnum.User, 'Current known file: `/repo/src/current.ts`'),
		message('assistant-two', RoleEnum.Assistant, 'Second response'),
		message('user-future', RoleEnum.User, 'Future file: `/future/secret.ts`'),
	];

	it('does no history extraction before review preparation', () => {
		const cache = new ConversationDiffPathCache('lazy', 'tab-lazy');
		expect(cache.getStats().parsedMessages).toBe(0);
	});

	it('uses only the reviewed message prefix and emits path-only snapshots', () => {
		const cache = new ConversationDiffPathCache('prefix', 'tab-prefix');
		const snapshot = cache.prepare(timeline, 'assistant-one', [file('older', '/repo/older.ts')]);

		expect(snapshot.filePaths).toContain('/repo/older.ts');
		expect(snapshot.filePaths).not.toContain('/repo/src/current.ts');
		expect(snapshot.filePaths).not.toContain('/future/secret.ts');
		expect(snapshot.directoryPaths).toContain('/repo');
		expect(snapshot.directoryPaths).not.toContain('/');
		expect(Object.keys(snapshot).toSorted()).toEqual(['directoryPaths', 'filePaths', 'populated']);
		expect(Object.isFrozen(snapshot)).toBe(true);
		expect(Object.isFrozen(snapshot.filePaths)).toBe(true);
		expect(Object.isFrozen(snapshot.directoryPaths)).toBe(true);
		expect(
			snapshot.filePaths.every(path => path.startsWith('/') || /^[A-Z]:\//.test(path) || path.startsWith('//'))
		).toBe(true);
	});

	it('reuses one prepared snapshot for the same message array and reviewed files', () => {
		const cache = new ConversationDiffPathCache('reuse', 'tab-reuse');
		const first = cache.prepare(timeline, 'assistant-one', [file('older', '/repo/older.ts')]);
		const parsedMessages = cache.getStats().parsedMessages;
		const repeated = cache.prepare(timeline, 'assistant-one', [file('older', '/repo/older.ts')]);

		expect(repeated).toBe(first);
		expect(cache.getStats().parsedMessages).toBe(parsedMessages);
	});

	it('accumulates all earlier user messages only when a target still needs history', () => {
		const cache = new ConversationDiffPathCache('combined', 'tab-combined');
		const snapshot = cache.prepare(timeline, 'assistant-two', [file('unknown', 'missing.ts')]);

		expect(snapshot.filePaths).toContain('/repo/older.ts');
		expect(snapshot.filePaths).toContain('/repo/src/current.ts');
		expect(snapshot.filePaths).not.toContain('/future/secret.ts');
	});

	it('reuses a contribution for equivalent freshly projected messages', () => {
		const cache = new ConversationDiffPathCache('projection', 'tab-projection');
		cache.prepare(timeline, 'assistant-two', [file('unknown', 'missing.ts')]);
		const parsedMessages = cache.getStats().parsedMessages;
		const clonedTimeline = timeline.map(value => ({ ...value }));

		cache.prepare(clonedTimeline, 'assistant-two', [file('unknown', 'missing.ts')]);

		expect(cache.getStats().parsedMessages).toBe(parsedMessages);
	});

	it('replaces a contribution when its user message is edited', () => {
		const cache = new ConversationDiffPathCache('edit', 'tab-edit');
		cache.prepare(timeline, 'assistant-two', [file('unknown', 'missing.ts')]);

		const editedTimeline = timeline.map(value =>
			value.id === 'user-two'
				? {
						...value,
						uiContent: 'Replacement file: `/replacement/new.ts`',
					}
				: value
		);
		const snapshot = cache.prepare(editedTimeline, 'assistant-two', [file('unknown', 'missing.ts')]);

		expect(snapshot.filePaths).toContain('/replacement/new.ts');
		expect(snapshot.filePaths).not.toContain('/repo/src/current.ts');
	});

	it('stops older extraction when the nearest contribution gives every terminal target', () => {
		const history = [
			message('older-user', RoleEnum.User, 'Older path: `/repo/older.ts`'),
			message('nearest-user', RoleEnum.User, 'Nearest path: `/repo/target.ts`'),
			message('review', RoleEnum.Assistant, 'Patch response'),
		];
		const cache = new ConversationDiffPathCache('terminal', 'tab-terminal');

		cache.prepare(history, 'review', [file('target', '/repo/target.ts')]);

		expect(cache.getStats().parsedMessages).toBe(1);
	});
});

describe('diff path cache - manual targets', () => {
	const timeline = [
		message('user-one', RoleEnum.User, 'Older path: `/repo/older.ts`'),
		message('assistant-one', RoleEnum.Assistant, 'First response'),
		message('user-two', RoleEnum.User, 'Current path: `/repo/current.ts`'),
		message('assistant-two', RoleEnum.Assistant, 'Second response'),
	];

	it('does not allow manual evidence to travel backward in the timeline', () => {
		const cache = new ConversationDiffPathCache('manual-time', 'tab-manual-time');
		cache.registerManualPath(timeline, 'assistant-two', '/manual/project/target.ts');

		const earlier = cache.prepare(timeline, 'assistant-one', [file('unknown', 'missing.ts')]);
		const current = cache.prepare(timeline, 'assistant-two', [file('unknown', 'missing.ts')]);

		expect(earlier.filePaths).not.toContain('/manual/project/target.ts');
		expect(current.filePaths).toContain('/manual/project/target.ts');
		expect(current.directoryPaths).toContain('/manual/project');
	});

	it('removes a manual target when its owning user message changes', () => {
		const cache = new ConversationDiffPathCache('manual-edit', 'tab-manual-edit');
		cache.registerManualPath(timeline, 'assistant-two', '/manual/project/target.ts');

		const editedTimeline = timeline.map(value =>
			value.id === 'user-two'
				? {
						...value,
						uiContent: 'The owner message changed.',
					}
				: value
		);
		const snapshot = cache.prepare(editedTimeline, 'assistant-two', [file('unknown', 'missing.ts')]);

		expect(snapshot.filePaths).not.toContain('/manual/project/target.ts');
	});
});

describe('diff path cache - allowed evidence sources', () => {
	it('includes settled Tool-call arguments but excludes assistant prose, Tool choices, and Tool outputs', () => {
		const history = [
			message('user', RoleEnum.User, 'No text path.'),
			message('tool-call', RoleEnum.Assistant, 'Assistant prose `/assistant/ignored.ts`', {
				uiToolCalls: [
					{
						id: 'call',
						callID: 'call',
						arguments: JSON.stringify({
							path: '/tools/known.ts',
							directory: '/tools/known-dir',
							result: '/tools/result-must-not-count.ts',
							resultPath: '/tools/result-path-must-not-count.ts',
							pattern: '/tools/*.ts',
							outputPath: '/tools/output-path-must-not-count.ts',
							nested: {
								filePath: '/tools/nested.ts',
							},
						}),
					},
				],
				uiToolChoices: [{ arguments: '/tools/choice-must-not-count.ts' }],
				uiToolOutputs: [{ arguments: '/tools/output-must-not-count.ts' }],
			}),
			message('review', RoleEnum.Assistant, 'Patch response'),
		];
		const cache = new ConversationDiffPathCache('tools', 'tab-tools');
		const snapshot = cache.prepare(history, 'review', [file('unknown', 'missing.ts')]);

		expect(snapshot.filePaths).toContain('/tools/known.ts');
		expect(snapshot.filePaths).toContain('/tools/nested.ts');
		expect(snapshot.filePaths).not.toContain('/assistant/ignored.ts');
		expect(snapshot.filePaths).not.toContain('/tools/result-must-not-count.ts');
		expect(snapshot.filePaths).not.toContain('/tools/result-path-must-not-count.ts');
		expect(snapshot.filePaths).not.toContain('/tools/output-path-must-not-count.ts');
		expect(snapshot.filePaths).not.toContain('/tools/choice-must-not-count.ts');
		expect(snapshot.filePaths).not.toContain('/tools/output-must-not-count.ts');
	});

	it('does not inspect Tool-call arguments while their owning message streams', () => {
		const history = [
			message('user', RoleEnum.User, 'No text path.'),
			message('tool-call', RoleEnum.Assistant, '', {
				status: Status.InProgress,
				uiToolCalls: [
					{
						id: 'call',
						callID: 'call',
						arguments: JSON.stringify({ path: '/tools/streaming-must-not-count.ts' }),
					},
				],
			}),
			message('review', RoleEnum.Assistant, 'Patch response'),
		];
		const cache = new ConversationDiffPathCache('streaming-tools', 'tab-streaming-tools');
		const snapshot = cache.prepare(history, 'review', [file('unknown', 'missing.ts')]);

		expect(snapshot.filePaths).not.toContain('/tools/streaming-must-not-count.ts');
	});

	it('includes durable user attachment references without retaining attachment objects', () => {
		const history = [
			message('attachment-user', RoleEnum.User, '', {
				inputs: [
					{
						attachmentReferences: [
							{
								file: {
									originalPath: '/attachments/known.ts',
									isDirectory: false,
								},
							},
						],
					},
				],
			}),
			message('review', RoleEnum.Assistant, 'Patch response'),
		];
		const cache = new ConversationDiffPathCache('attachments', 'tab-attachments');
		const snapshot = cache.prepare(history, 'review', [file('unknown', 'missing.ts')]);

		expect(snapshot.filePaths).toContain('/attachments/known.ts');
	});
});

describe('diff path cache - bounded footprint and isolation', () => {
	it('keeps retained path evidence within its declared character budget', () => {
		const payload = 'x'.repeat(4050);
		const requiredMessages = Math.ceil(DIFF_PATH_CACHE_LIMITS.maxRetainedPathCharacters / (payload.length + 32)) + 4;
		const history = Array.from({ length: requiredMessages }, (_, index) =>
			message(`user-${index}`, RoleEnum.User, `/cache/${payload}${String(index).padStart(4, '0')}.ts`)
		);
		history.push(message('review', RoleEnum.Assistant, 'Patch response'));

		const cache = new ConversationDiffPathCache('bounded', 'tab-bounded');
		cache.prepare(history, 'review', [file('unknown', 'missing.ts')]);
		const stats = cache.getStats();

		expect(stats.retainedPathCharacters).toBeLessThanOrEqual(DIFF_PATH_CACHE_LIMITS.maxRetainedPathCharacters);
		expect(stats.retainedPathReferences).toBeLessThanOrEqual(DIFF_PATH_CACHE_LIMITS.maxRetainedPathReferences);
	});

	it('does not share evidence between conversations', () => {
		const first = new ConversationDiffPathCache('one', 'tab-one');
		const second = new ConversationDiffPathCache('two', 'tab-two');
		const firstHistory = [
			message('first-user', RoleEnum.User, 'Known path: `/first/private.ts`'),
			message('first-review', RoleEnum.Assistant, 'Patch response'),
		];
		const secondHistory = [
			message('second-user', RoleEnum.User, 'No filesystem path.'),
			message('second-review', RoleEnum.Assistant, 'Patch response'),
		];

		first.prepare(firstHistory, 'first-review', [file('first', '/first/private.ts')]);
		const isolated = second.prepare(secondHistory, 'second-review', [file('unknown', 'missing.ts')]);

		expect(isolated.filePaths).not.toContain('/first/private.ts');
	});
});
