const WRITE_CONCURRENCY = 3;

const pathWriteTails = new Map<string, Promise<void>>();

let writeBarrier: Promise<void> = Promise.resolve();
let activeWrites = 0;

const writeWaiters: Array<() => void> = [];

async function acquireWriteCapacity(): Promise<() => void> {
	if (activeWrites >= WRITE_CONCURRENCY) {
		await new Promise<void>(resolve => {
			writeWaiters.push(resolve);
		});
	} else {
		activeWrites += 1;
	}

	return () => {
		const next = writeWaiters.shift();

		if (next) {
			next();
		} else {
			activeWrites -= 1;
		}
	};
}

/**
 * The caller supplies normalized path identities.
 *
 * An absent identity reserves a barrier across all known write queues.
 * This is appropriate for multi-file applications and renames.
 */
export async function withDiffWriteSlot<T>(pathIdentity: string | undefined, work: () => Promise<T>): Promise<T> {
	const key = pathIdentity ?? '';
	const global = !key;

	const previous = global
		? Promise.all([writeBarrier, ...pathWriteTails.values()]).then(() => undefined)
		: Promise.all([writeBarrier, pathWriteTails.get(key)]).then(() => undefined);

	let releaseQueue!: () => void;

	const tail = new Promise<void>(resolve => {
		releaseQueue = resolve;
	});

	if (global) {
		writeBarrier = tail;
	} else {
		pathWriteTails.set(key, tail);
	}

	await previous;

	const releaseCapacity = await acquireWriteCapacity();

	try {
		return await work();
	} finally {
		releaseCapacity();
		releaseQueue();

		if (!global && pathWriteTails.get(key) === tail) {
			pathWriteTails.delete(key);
		}
	}
}
