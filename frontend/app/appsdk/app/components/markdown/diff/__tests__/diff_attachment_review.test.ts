import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MessageDiffBlockSource } from '@/appsdk/app/components/markdown/diff/diff_inventory';
import type { DiffPathFileLike } from '@/appsdk/app/components/markdown/diff/diff_path_cache';
import type { AttachmentHandle } from '@/appsdk/contexts/spec/attachment';
import type { ApplyUnifiedDiffOut } from '@/appsdk/host/spec/unified_diff';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import { DiffApplyRuntime } from '@/appsdk/app/components/markdown/diff/diff_apply_controller';
import {
	ConversationDiffPathCache,
	EMPTY_DIFF_PATH_CACHE,
	inferInteractiveDiffTargets,
} from '@/appsdk/app/components/markdown/diff/diff_path_cache';
import { createDiffPathReviewSource } from '@/appsdk/app/components/markdown/diff/diff_path_context';
import { MessageDiffStore } from '@/appsdk/app/components/markdown/diff/diff_scope';
import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { AttachmentContentBlockMode, AttachmentKind } from '@/appsdk/contexts/spec/attachment';
import { ApplyUnifiedDiffStatus } from '@/appsdk/host/spec/unified_diff';
import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

vi.mock('@/appsdk/app/spec/appapi', () => ({
	hostAppAPI: {
		applyUnifiedDiff: vi.fn(),
	},
}));

vi.mock('@/appsdk/app/components/markdown/diff/diff_apply_modal', () => ({
	DiffApplyModal: () => null,
}));

// oxlint-disable-next-line typescript/unbound-method
const applyUnifiedDiff = vi.mocked(hostAppAPI.applyUnifiedDiff);

function message(
	id: string,
	role: RoleEnum,
	uiContent = '',
	extra: Record<string, unknown> = {}
): UIConversationMessage {
	return {
		id,
		role,
		uiContent,
		status: Status.Completed,
		createdAt: '2026-01-01T00:00:00.000Z',
		...extra,
	} as UIConversationMessage;
}

function handle(path: string, kind = AttachmentKind.file): AttachmentHandle {
	return {
		attachmentID: 'attachment',
		snapshotID: 'snapshot',
		kind,
		mode: kind === AttachmentKind.image ? AttachmentContentBlockMode.image : AttachmentContentBlockMode.text,
		origPath: path,
		path,
		name: 'display-name.ts',
		label: 'Display label',
	};
}

function target(path: string): DiffPathFileLike {
	return {
		id: 'target',
		kind: 'modify',
		oldPath: path,
		newPath: path,
	};
}

function patch(path: string): string {
	return [
		`--- ${path}`,
		`+++ ${path}`,
		'@@ -1,5 +1,5 @@',
		' first',
		' before',
		'-old',
		'+new',
		' after',
		' last',
		'',
	].join('\n');
}

function result(dryRun: boolean, resolvedPath: string): ApplyUnifiedDiffOut {
	const status = dryRun ? ApplyUnifiedDiffStatus.Applicable : ApplyUnifiedDiffStatus.Applied;
	const appliedHunks = dryRun ? 0 : 1;
	return {
		ok: true,
		dryRun,
		status,
		message: dryRun ? 'Applicable.' : 'Applied.',
		summary: {
			files: 1,
			hunks: 1,
			appliedHunks,
			alreadyAppliedHunks: 0,
			addedLines: 1,
			deletedLines: 1,
		},
		files: [
			{
				ok: true,
				fileKey: 'file',
				resolvedPath,
				status,
				hunks: 1,
				appliedHunks,
				alreadyAppliedHunks: 0,
				addedLines: 1,
				deletedLines: 1,
			},
		],
	};
}

function wiredStore(
	initialHistory: UIConversationMessage[],
	blocks: MessageDiffBlockSource[] = [{ id: 'block', language: 'diff', diffText: patch('src/file.ts') }]
) {
	let history = initialHistory;
	const cache = new ConversationDiffPathCache('conversation', 'tab');
	const pathSource = createDiffPathReviewSource(cache, () => history, 'review');
	const store = new MessageDiffStore(false, true, 'message', 'tab');
	store.configure(false, true, pathSource);
	store.setSources(blocks);
	store.prepareFileInventory();

	const runtimes = new Map<string, DiffApplyRuntime>();
	const unsubscribers: Array<() => void> = [];
	for (const block of store.getSnapshot().blocks) {
		if (!block.parsed) {
			throw new Error('The test inventory was not prepared.');
		}
		const runtime = new DiffApplyRuntime(block.parsed, EMPTY_DIFF_PATH_CACHE);
		runtimes.set(block.id, runtime);
		unsubscribers.push(
			runtime.subscribe(() => {
				store.publishController(block.id, runtime.getSnapshot());
			})
		);
		store.publishController(block.id, runtime.getSnapshot());
	}

	return {
		cache,
		pathSource,
		store,
		runtimes,
		setHistory(next: UIConversationMessage[]): void {
			history = next;
		},
		dispose(): void {
			store.dispose();
			for (const unsubscribe of unsubscribers) {
				unsubscribe();
			}
		},
	};
}

beforeEach(() => {
	applyUnifiedDiff.mockReset();
	applyUnifiedDiff.mockImplementation(async args =>
		result(args.dryRun === true, args.fileTargets?.[0]?.targetPath ?? args.candidatePaths?.[0] ?? '')
	);
});

describe('durable attachment handle evidence', () => {
	it.each([AttachmentKind.file, AttachmentKind.image])('uses absolute %s handle paths directly', kind => {
		const attached = {
			...handle('/workspace/src/file.ts', kind),
			path: '/cache/materialized-copy',
			label: '/labels/not-a-target.ts',
			name: '/names/not-a-target.ts',
		};
		const history = [
			message('user', RoleEnum.User, '', { attachmentHandles: [attached] }),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const cache = new ConversationDiffPathCache('handles', 'tab');
		const file = target('src/file.ts');
		const snapshot = cache.prepare(history, 'review', [file]);

		expect(snapshot.filePaths).toEqual(['/workspace/src/file.ts']);
		expect(snapshot.directoryPaths).toContain('/workspace/src');
		expect(inferInteractiveDiffTargets([file], snapshot).get(file.id)?.candidates).toEqual(['/workspace/src/file.ts']);
	});

	it('uses path when origPath is absent, but never uses a label or name', () => {
		const history = [
			message('user', RoleEnum.User, '', {
				attachmentHandles: [
					{ ...handle('/workspace/src/file.ts'), origPath: undefined },
					{
						...handle('/unused'),
						origPath: undefined,
						path: undefined,
						label: '/labels/not-a-target.ts',
						name: '/names/not-a-target.ts',
					},
					handle('/urls/not-a-target.ts', AttachmentKind.url),
				],
			}),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const cache = new ConversationDiffPathCache('fallback', 'tab');

		expect(cache.prepare(history, 'review').filePaths).toEqual(['/workspace/src/file.ts']);
	});

	it('reads handle collections and handle references inside an admitted object envelope', () => {
		const history = [
			message('user', RoleEnum.User, '`/streaming/not-a-target.ts`', {
				status: Status.InProgress,
				inputs: {
					submission: {
						input: {
							message: {
								attachments: [handle('/workspace/src/file.ts')],
								attachmentReferences: [
									{
										kind: 'image',
										handle: handle('/workspace/image.png', AttachmentKind.image),
									},
								],
							},
						},
					},
				},
			}),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const cache = new ConversationDiffPathCache('envelope', 'tab');

		expect(cache.prepare(history, 'review').filePaths.toSorted()).toEqual(
			['/workspace/src/file.ts', '/workspace/image.png'].toSorted()
		);
	});

	it('still excludes provisional local attachments and user text', () => {
		const history = [
			message('pending', RoleEnum.User, '`/pending/text.ts`', {
				status: Status.InProgress,
				attachments: [
					{
						fileRef: {
							origPath: '/pending/file.ts',
							path: '/pending/file.ts',
							isDir: false,
						},
					},
				],
			}),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const cache = new ConversationDiffPathCache('pending', 'tab');

		expect(cache.prepare(history, 'review').filePaths).toEqual([]);
		expect(cache.getStats().parsedMessages).toBe(0);
	});

	it('does not traverse arbitrary handle metadata', () => {
		const attached = handle('/workspace/src/file.ts');
		Object.defineProperty(attached, 'contentBlock', {
			enumerable: true,
			get() {
				throw new Error('Attachment content must not be read.');
			},
		});
		const history = [
			message('user', RoleEnum.User, '', { attachmentHandles: [attached] }),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const cache = new ConversationDiffPathCache('metadata', 'tab');

		expect(cache.prepare(history, 'review').filePaths).toEqual(['/workspace/src/file.ts']);
	});

	it('permits a manual target for an admitted in-progress owner and invalidates it on edit', () => {
		const history = [
			message('user', RoleEnum.User, 'Original request', {
				status: Status.InProgress,
				attachmentHandles: [handle('/workspace/src/file.ts')],
			}),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const cache = new ConversationDiffPathCache('manual', 'tab');

		cache.registerManualPath(history, 'review', '/manual/target.ts');
		expect(cache.prepare(history, 'review').filePaths).toContain('/manual/target.ts');

		const edited = [{ ...history[0], uiContent: 'Edited request' }, history[1]];
		expect(cache.prepare(edited, 'review').filePaths).not.toContain('/manual/target.ts');
	});
});

describe('attachment Review integration', () => {
	it.each([
		{ label: 'new admitted', status: Status.InProgress },
		{ label: 'loaded', status: Status.Completed },
	])('reviews $label handles with a constrained backend request', async ({ status }) => {
		const fixture = wiredStore([
			message('user', RoleEnum.User, '', {
				status,
				attachmentHandles: [handle('/workspace/src/file.ts')],
			}),
			message('review', RoleEnum.Assistant, patch('src/file.ts')),
		]);
		try {
			fixture.store.openDetails('block');
			expect(fixture.cache.getStats().parsedMessages).toBe(0);
			expect(applyUnifiedDiff).not.toHaveBeenCalled();

			await fixture.store.reviewAll();

			expect(applyUnifiedDiff).toHaveBeenCalledTimes(1);
			expect(applyUnifiedDiff).toHaveBeenCalledWith(
				expect.objectContaining({
					dryRun: true,
					candidatePaths: ['/workspace/src/file.ts'],
					fileTargets: [
						{
							oldPath: 'src/file.ts',
							newPath: 'src/file.ts',
							targetPath: '/workspace/src/file.ts',
						},
					],
				})
			);
			expect(fixture.runtimes.get('block')?.getSnapshot().files[0].status).toBe('ready');
			expect(fixture.store.getSnapshot().pathCache?.filePaths).toEqual(['/workspace/src/file.ts']);

			const parsedMessages = fixture.cache.getStats().parsedMessages;
			await fixture.store.reviewAll(true);
			expect(fixture.cache.getStats().parsedMessages).toBe(parsedMessages);
		} finally {
			fixture.dispose();
		}
	});

	it('keeps older evidence when only the newer file is reviewed again', async () => {
		const fixture = wiredStore(
			[
				message('older', RoleEnum.User, '', { attachmentHandles: [handle('/older/a.ts')] }),
				message('newer', RoleEnum.User, '', { attachmentHandles: [handle('/newer/b.ts')] }),
				message('review', RoleEnum.Assistant, 'Patch'),
			],
			[{ id: 'block', language: 'diff', diffText: patch('/older/a.ts') + patch('/newer/b.ts') }]
		);
		try {
			await fixture.store.reviewAll();
			await fixture.store.reviewFile('block', 'section-2', true);

			const files = fixture.runtimes.get('block')?.getSnapshot().files;
			expect(files?.[0].status).toBe('ready');
			expect(files?.[0].targetPath).toBe('/older/a.ts');
			expect(files?.[1].status).toBe('ready');
			expect(fixture.store.getSnapshot().pathCache?.filePaths).toContain('/older/a.ts');
		} finally {
			fixture.dispose();
		}
	});

	it('invalidates other controllers before a new review establishes a fresh baseline', async () => {
		const history = [
			message('older', RoleEnum.User, '', { attachmentHandles: [handle('/older/a.ts')] }),
			message('newer', RoleEnum.User, '', { attachmentHandles: [handle('/newer/b.ts')] }),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const fixture = wiredStore(history, [
			{ id: 'older-block', language: 'diff', diffText: patch('/older/a.ts') },
			{ id: 'newer-block', language: 'diff', diffText: patch('/newer/b.ts') },
		]);
		try {
			await fixture.store.reviewAll();
			fixture.setHistory([
				message('older', RoleEnum.User, '', { attachmentHandles: [handle('/replacement/a.ts')] }),
				history[1],
				history[2],
			]);

			await fixture.store.reviewBlock('newer-block', true);

			const older = fixture.runtimes.get('older-block')?.getSnapshot().files[0];
			expect(older?.status).toBe('pending');
			expect(older?.targetPath).toBe('');
			expect(older?.canApply).toBe(false);

			await fixture.store.applyAll();

			const writes = applyUnifiedDiff.mock.calls.filter(([args]) => args.dryRun === false);
			expect(writes).toHaveLength(1);
			expect(writes[0][0].candidatePaths).toEqual(['/newer/b.ts']);
		} finally {
			fixture.dispose();
		}
	});
});

describe('review freshness without retained timelines', () => {
	it('does not depend on an old WeakRef surviving and still detects a handle edit', () => {
		let history = [
			message('user', RoleEnum.User, '', { attachmentHandles: [handle('/workspace/src/file.ts')] }),
			message('review', RoleEnum.Assistant, 'Patch'),
		];
		const cache = new ConversationDiffPathCache('freshness', 'tab');
		const pathSource = createDiffPathReviewSource(cache, () => history, 'review');
		pathSource.prepare([target('src/file.ts')]);

		history = structuredClone(history);
		const deref = vi.spyOn(WeakRef.prototype, 'deref').mockReturnValue(undefined);
		try {
			expect(pathSource.isCurrent()).toBe(true);
		} finally {
			deref.mockRestore();
		}

		history = [message('user', RoleEnum.User, '', { attachmentHandles: [handle('/changed/src/file.ts')] }), history[1]];
		expect(pathSource.isCurrent()).toBe(false);
	});
});
