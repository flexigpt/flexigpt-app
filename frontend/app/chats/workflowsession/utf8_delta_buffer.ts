export type UTF8DeltaResult = 'changed' | 'unchanged' | 'buffered' | 'invalid';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const MAX_PENDING_CHUNKS = 1024;
const MAX_PENDING_BYTES = 4 * 1024 * 1024;

/**
 * Accumulates one text or thinking stream by UTF-8 byte offset.
 *
 * Offsets are independent for each model operation and each stream kind.
 * Overlapping bytes must match. Out-of-order chunks remain buffered until
 * their preceding bytes arrive.
 */
export class UTF8DeltaBuffer {
	private value = '';
	private length = 0;
	private pendingBytes = 0;
	private readonly pending = new Map<number, Uint8Array>();

	getText(): string {
		return this.value;
	}

	getByteLength(): number {
		return this.length;
	}

	replace(value: string): void {
		this.value = value;
		this.length = encoder.encode(value).length;
		this.pending.clear();
		this.pendingBytes = 0;
	}

	append(offset: number, text: string): UTF8DeltaResult {
		if (!Number.isSafeInteger(offset) || offset < 0) {
			return 'invalid';
		}

		const bytes = encoder.encode(text);
		if (!Number.isSafeInteger(offset + bytes.length)) {
			return 'invalid';
		}
		if (bytes.length === 0) {
			return 'unchanged';
		}

		if (offset > this.length) {
			const existing = this.pending.get(offset);
			if (existing) {
				const common = Math.min(existing.length, bytes.length);
				for (let index = 0; index < common; index += 1) {
					if (existing[index] !== bytes[index]) {
						return 'invalid';
					}
				}
				if (bytes.length <= existing.length) {
					return 'buffered';
				}

				const nextBytes = this.pendingBytes - existing.length + bytes.length;
				if (nextBytes > MAX_PENDING_BYTES) {
					return 'invalid';
				}
				this.pending.set(offset, bytes);
				this.pendingBytes = nextBytes;
				return 'buffered';
			}

			if (this.pending.size >= MAX_PENDING_CHUNKS || this.pendingBytes + bytes.length > MAX_PENDING_BYTES) {
				return 'invalid';
			}

			this.pending.set(offset, bytes);
			this.pendingBytes += bytes.length;
			return 'buffered';
		}

		const first = this.apply(offset, bytes);
		if (first === undefined) {
			return 'invalid';
		}
		let changed = first;

		while (true) {
			let nextOffset: number | undefined;
			for (const candidate of this.pending.keys()) {
				if (candidate <= this.length && (nextOffset === undefined || candidate < nextOffset)) {
					nextOffset = candidate;
				}
			}
			if (nextOffset === undefined) {
				break;
			}

			const next = this.pending.get(nextOffset);
			if (!next) {
				break;
			}
			this.pending.delete(nextOffset);
			this.pendingBytes -= next.length;

			const applied = this.apply(nextOffset, next);
			if (applied === undefined) {
				return 'invalid';
			}
			changed ||= applied;
		}

		return changed ? 'changed' : 'unchanged';
	}

	private apply(offset: number, bytes: Uint8Array): boolean | undefined {
		const overlap = Math.min(bytes.length, this.length - offset);

		if (overlap > 0) {
			const existing = encoder.encode(this.value);
			for (let index = 0; index < overlap; index += 1) {
				if (existing[offset + index] !== bytes[index]) {
					return undefined;
				}
			}
		}

		const suffix = bytes.subarray(overlap);
		if (suffix.length === 0) {
			return false;
		}

		try {
			const decoded = decoder.decode(suffix);
			this.value += decoded;
			this.length += suffix.length;
			return true;
		} catch {
			return undefined;
		}
	}
}
