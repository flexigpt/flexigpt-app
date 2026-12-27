import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiffPathCacheSnapshot } from '@/appsdk/app/components/markdown/diff/diff_path_cache';
import type { DiffPathReviewSource } from '@/appsdk/app/components/markdown/diff/diff_path_context';
import type { ApplyUnifiedDiffOut } from '@/appsdk/host/spec/unified_diff';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import { DiffApplyRuntime } from '@/appsdk/app/components/markdown/diff/diff_apply_controller';
import { parseInteractiveDiff } from '@/appsdk/app/components/markdown/diff/diff_apply_model';
import { EMPTY_DIFF_PATH_CACHE } from '@/appsdk/app/components/markdown/diff/diff_path_cache';
import { sameDiffPathReviewPrefix } from '@/appsdk/app/components/markdown/diff/diff_path_context';
import { MessageDiffStore } from '@/appsdk/app/components/markdown/diff/diff_scope';
import { hostAppAPI } from '@/appsdk/app/spec/appapi';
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

const PATCH = [
	'--- a/src/file.ts',
	'+++ b/src/file.ts',
	'@@ -1,3 +1,3 @@',
	' before',
	'-old',
	'+new',
	' after',
	'',
].join('\n');

const PATHS: DiffPathCacheSnapshot = {
	scopeKey: 'conversation',
	populated: true,
	filePaths: ['/repo/src/file.ts'],
	directoryPaths: ['/repo/src', '/repo'],
};

// oxlint-disable-next-line typescript/unbound-method
const applyUnifiedDiff = vi.mocked(hostAppAPI.applyUnifiedDiff);

function result(dryRun = true, resolvedPath = '/repo/src/file.ts'): ApplyUnifiedDiffOut {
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

function source() {
	return {
		scopeKey: 'conversation',
		ownerID: 'tab',
		prepare: vi.fn(() => PATHS),
		isCurrent: vi.fn(() => true),
		registerManualPath: vi.fn(),
	} satisfies DiffPathReviewSource;
}

function wiredStore(pathSource = source()) {
	const store = new MessageDiffStore(false, true, 'message', 'tab');
	store.configure(false, true, pathSource);
	store.setSources([{ id: 'block', language: 'diff', diffText: PATCH }]);
	store.prepareFileInventory();

	const parsed = store.getSnapshot().blocks[0].parsed;
	if (!parsed) {
		throw new Error('The test inventory was not prepared.');
	}

	const runtime = new DiffApplyRuntime(parsed, EMPTY_DIFF_PATH_CACHE);
	const unsubscribe = runtime.subscribe(() => {
		store.publishController('block', runtime.getSnapshot());
	});
	store.publishController('block', runtime.getSnapshot());

	return {
		store,
		runtime,
		pathSource,
		dispose: () => {
			store.dispose();
			unsubscribe();
		},
	};
}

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

beforeEach(() => {
	applyUnifiedDiff.mockReset();
	applyUnifiedDiff.mockResolvedValue(result());
});

describe('message diff action boundaries', () => {
	it('does not parse patches or collect paths when sources are published', () => {
		const pathSource = source();
		const store = new MessageDiffStore(false, true, 'message', 'tab');
		store.configure(false, true, pathSource);
		store.setSources([{ id: 'block', language: 'diff', diffText: PATCH }]);

		expect(store.getSnapshot().blocks[0].parsed).toBeUndefined();
		expect(pathSource.prepare).not.toHaveBeenCalled();
		expect(applyUnifiedDiff).not.toHaveBeenCalled();

		store.prepareFileInventory();
		const parsed = store.getSnapshot().blocks[0].parsed;
		expect(parsed?.files).toHaveLength(1);

		store.prepareFileInventory();
		expect(store.getSnapshot().blocks[0].parsed).toBe(parsed);
		expect(pathSource.prepare).not.toHaveBeenCalled();

		store.openDetails('block');
		expect(pathSource.prepare).not.toHaveBeenCalled();
		expect(applyUnifiedDiff).not.toHaveBeenCalled();
		store.dispose();
	});

	it('prepares candidates before the first backend Review all request', async () => {
		const fixture = wiredStore();
		try {
			await fixture.store.reviewAll();

			expect(fixture.pathSource.prepare).toHaveBeenCalledTimes(1);
			expect(applyUnifiedDiff).toHaveBeenCalledTimes(1);
			expect(applyUnifiedDiff).toHaveBeenCalledWith(
				expect.objectContaining({
					dryRun: true,
					candidatePaths: ['/repo/src/file.ts'],
					fileTargets: [
						{
							oldPath: 'src/file.ts',
							newPath: 'src/file.ts',
							targetPath: '/repo/src/file.ts',
						},
					],
				})
			);
			expect(fixture.runtime.getSnapshot().files[0].status).toBe('ready');
		} finally {
			fixture.dispose();
		}
	});

	it('does not write after the reviewed history becomes stale', async () => {
		const fixture = wiredStore();
		try {
			await fixture.store.reviewAll();
			fixture.pathSource.isCurrent.mockReturnValue(false);

			await fixture.store.applyAll();

			expect(applyUnifiedDiff).toHaveBeenCalledTimes(1);
			expect(fixture.pathSource.prepare).toHaveBeenCalledTimes(1);
			expect(fixture.store.getSnapshot().notice).toContain('Review again');
			expect(fixture.runtime.getSnapshot().submittableFileCount).toBe(0);
		} finally {
			fixture.dispose();
		}
	});

	it('can restore its path source after disposal and effect setup replay', async () => {
		const fixture = wiredStore();
		try {
			fixture.store.dispose();
			fixture.store.resume();
			fixture.store.configure(false, true, fixture.pathSource);

			await fixture.store.reviewAll();

			expect(fixture.pathSource.prepare).toHaveBeenCalledTimes(1);
			expect(applyUnifiedDiff).toHaveBeenCalledTimes(1);
		} finally {
			fixture.dispose();
		}
	});
});

describe('diff runtime evidence and backend authority', () => {
	it('does not send an unconstrained request', async () => {
		const runtime = new DiffApplyRuntime(parseInteractiveDiff(PATCH, 'diff'), EMPTY_DIFF_PATH_CACHE);

		await runtime.reviewAll();

		expect(applyUnifiedDiff).not.toHaveBeenCalled();
		expect(runtime.getSnapshot().files[0].status).toBe('needs-info');
	});

	it('preserves the backend resolved path instead of substituting the requested path', async () => {
		applyUnifiedDiff.mockResolvedValue(result(true, '/canonical/project/src/file.ts'));
		const runtime = new DiffApplyRuntime(parseInteractiveDiff(PATCH, 'diff'), PATHS);

		await runtime.reviewAll();

		expect(runtime.getSnapshot().files[0].status).toBe('ready');
		expect(runtime.getSnapshot().files[0].reviewOutcome?.resolvedTargetPath).toBe('/canonical/project/src/file.ts');
	});

	it('invalidates a changed ambiguous candidate set', async () => {
		const initial: DiffPathCacheSnapshot = {
			scopeKey: 'conversation',
			populated: true,
			filePaths: ['/one/src/file.ts', '/two/src/file.ts'],
			directoryPaths: [],
		};
		const runtime = new DiffApplyRuntime(parseInteractiveDiff(PATCH, 'diff'), initial);
		applyUnifiedDiff.mockResolvedValue(result(true, '/one/src/file.ts'));

		await runtime.reviewAll();
		expect(runtime.getSnapshot().files[0].status).toBe('ready');

		runtime.setPathCache({
			...initial,
			filePaths: ['/one/src/file.ts', '/three/src/file.ts'],
		});
		expect(runtime.getSnapshot().files[0].status).toBe('pending');

		await runtime.reviewAll();

		expect(applyUnifiedDiff).toHaveBeenCalledTimes(2);
		expect(applyUnifiedDiff).toHaveBeenLastCalledWith(
			expect.objectContaining({
				dryRun: true,
				candidatePaths: ['/one/src/file.ts', '/three/src/file.ts'],
			})
		);
	});

	it('removes an explicit target when its scoped manual evidence disappears', () => {
		const runtime = new DiffApplyRuntime(parseInteractiveDiff(PATCH, 'diff'), {
			scopeKey: 'conversation',
			populated: true,
			filePaths: ['/manual/src/file.ts'],
			directoryPaths: [],
		});
		const fileID = runtime.getSnapshot().files[0].file.id;
		runtime.setTargetPath(fileID, '/manual/src/file.ts');

		runtime.setPathCache({
			scopeKey: 'conversation',
			populated: true,
			filePaths: [],
			directoryPaths: [],
		});

		expect(runtime.getSnapshot().files[0].targetPath).toBe('');
		expect(runtime.getSnapshot().files[0].candidates).toEqual([]);
		expect(runtime.getSnapshot().submittableFileCount).toBe(0);
	});

	it('clears a populated scope when configured with the initial empty snapshot', async () => {
		const runtime = new DiffApplyRuntime(parseInteractiveDiff(PATCH, 'diff'), PATHS);
		await runtime.reviewAll();

		runtime.configure(EMPTY_DIFF_PATH_CACHE);

		expect(runtime.getSnapshot().candidatesPopulated).toBe(false);
		expect(runtime.getSnapshot().files[0].status).toBe('pending');
		expect(runtime.getSnapshot().submittableFileCount).toBe(0);
	});

	it.each(['src/file.ts', '/', 'C:/', '//server/share', '/repo/../file.ts', '/repo/*.ts', '  /repo/\\d+/i  '])(
		'never submits invalid manual target %s',
		async target => {
			const runtime = new DiffApplyRuntime(parseInteractiveDiff(PATCH, 'diff'), PATHS);
			const fileID = runtime.getSnapshot().files[0].file.id;
			runtime.setTargetPath(fileID, target);

			await runtime.reviewAll(true);
			await runtime.applyReady();

			expect(applyUnifiedDiff).not.toHaveBeenCalled();
			expect(runtime.getSnapshot().files[0].status).toBe('needs-info');
			expect(runtime.getSnapshot().submittableFileCount).toBe(0);
		}
	);

	it('includes both inferred rename locations in a constrained request', async () => {
		const patch = [
			'--- /source/old.ts',
			'+++ /destination/new.ts',
			'@@ -1,3 +1,3 @@',
			' before',
			'-old',
			'+new',
			' after',
			'',
		].join('\n');
		const runtime = new DiffApplyRuntime(parseInteractiveDiff(patch, 'diff'), {
			scopeKey: 'conversation',
			populated: true,
			filePaths: ['/source/old.ts'],
			directoryPaths: ['/destination'],
		});

		await runtime.reviewAll();

		expect(applyUnifiedDiff).toHaveBeenCalledWith(
			expect.objectContaining({
				dryRun: true,
				candidatePaths: ['/source/old.ts', '/destination/new.ts'],
			})
		);
	});

	it('uses a backend write request for Apply', async () => {
		const runtime = new DiffApplyRuntime(parseInteractiveDiff(PATCH, 'diff'), PATHS);
		applyUnifiedDiff.mockResolvedValue(result(false));

		await runtime.applyReady();

		expect(applyUnifiedDiff).toHaveBeenCalledWith(
			expect.objectContaining({
				dryRun: false,
				candidatePaths: ['/repo/src/file.ts'],
			})
		);
		expect(runtime.getSnapshot().files[0].status).toBe('applied');
	});
});

describe('review prefix freshness', () => {
	it('ignores future messages but detects edits in the reviewed prefix', () => {
		const history = [
			message('user', RoleEnum.User, '`/repo/src/file.ts`'),
			message('assistant', RoleEnum.Assistant, PATCH),
		];
		const appended = [...history, message('future', RoleEnum.User, '`/future/file.ts`')];

		expect(sameDiffPathReviewPrefix(history, appended, 'assistant')).toBe(true);
		expect(
			sameDiffPathReviewPrefix(history, [{ ...history[0], uiContent: '`/other/src/file.ts`' }, history[1]], 'assistant')
		).toBe(false);
	});

	it('accepts equivalent freshly projected loaded attachment evidence', () => {
		const inputs = [
			{
				submission: {
					input: {
						message: {
							attachmentReferences: [
								{
									file: {
										originalPath: '/workspace/project/src/file.ts',
										isDirectory: false,
									},
								},
							],
						},
					},
				},
			},
		];
		const history = [
			message('user', RoleEnum.User, 'Review this attachment.', { inputs }),
			message('assistant', RoleEnum.Assistant, PATCH),
		];
		const equivalent = [
			message('user', RoleEnum.User, 'Review this attachment.', { inputs: structuredClone(inputs) }),
			history[1],
		];
		const changed = [
			message('user', RoleEnum.User, 'Review this attachment.', {
				inputs: [
					{
						submission: {
							input: {
								message: {
									attachmentReferences: [{ file: { originalPath: '/other/src/file.ts', isDirectory: false } }],
								},
							},
						},
					},
				],
			}),
			history[1],
		];

		expect(sameDiffPathReviewPrefix(history, equivalent, 'assistant')).toBe(true);
		expect(sameDiffPathReviewPrefix(history, changed, 'assistant')).toBe(false);
	});

	it('detects replacement of an attachment collection without reading its contents', () => {
		const history = [
			message('user', RoleEnum.User, '', {
				attachmentHandles: [
					{
						attachmentID: 'attachment',
						snapshotID: 'old',
						label: 'file.ts',
						kind: 'file',
						mode: 'text',
					},
				],
			}),
			message('assistant', RoleEnum.Assistant, PATCH),
		];
		const changed = [
			message('user', RoleEnum.User, '', {
				attachmentHandles: [
					{
						attachmentID: 'attachment',
						snapshotID: 'new',
						label: 'file.ts',
						kind: 'file',
						mode: 'text',
					},
				],
			}),
			history[1],
		];

		expect(sameDiffPathReviewPrefix(history, changed, 'assistant')).toBe(false);
	});
});
