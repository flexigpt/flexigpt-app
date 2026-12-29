export type UTF8DeltaResult = 'changed' | 'unchanged' | 'buffered' | 'invalid';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const MAX_PENDING_CHUNKS = 1024;
const MAX_PENDING_BYTES = 4 * 1024 * 1024;

export class UTF8DeltaBuffer {
	private value = '';
	private length = 0;
	private applied = new Uint8Array(0);
	private pendingBytes = 0;
	private readonly pending = new Map<number, Uint8Array>();

	public getText(): string {
		return this.value;
	}

	public getByteLength(): number {
		return this.length;
	}

	public replace(value: string): void {
		const bytes = encoder.encode(value);
		this.value = value;
		this.length = bytes.length;
		this.applied = bytes;
		this.pending.clear();
		this.pendingBytes = 0;
	}

	public append(offset: number, text: string): UTF8DeltaResult {
		if (!Number.isSafeInteger(offset) || offset < 0 || typeof text !== 'string') {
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

				const nextSize = this.pendingBytes - existing.length + bytes.length;
				if (nextSize > MAX_PENDING_BYTES) {
					return 'invalid';
				}
				this.pending.set(offset, bytes);
				this.pendingBytes = nextSize;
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
			changed = applied || changed;
		}

		return changed ? 'changed' : 'unchanged';
	}

	private reserve(required: number): void {
		if (this.applied.length >= required) {
			return;
		}

		const capacity = Math.max(required, Math.max(256, this.applied.length * 2));
		const next = new Uint8Array(capacity);
		next.set(this.applied.subarray(0, this.length));
		this.applied = next;
	}

	private apply(offset: number, bytes: Uint8Array): boolean | undefined {
		const overlap = Math.min(bytes.length, this.length - offset);

		for (let index = 0; index < overlap; index += 1) {
			if (this.applied[offset + index] !== bytes[index]) {
				return undefined;
			}
		}

		const suffix = bytes.subarray(overlap);
		if (suffix.length === 0) {
			return false;
		}

		let decoded: string;
		try {
			decoded = decoder.decode(suffix);
		} catch {
			return undefined;
		}

		this.reserve(this.length + suffix.length);
		this.applied.set(suffix, this.length);
		this.length += suffix.length;
		this.value += decoded;
		return true;
	}
}
