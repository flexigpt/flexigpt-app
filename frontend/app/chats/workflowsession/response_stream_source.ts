import type { MessageStreamSource } from '@/chats/messages/message_stream_snapshot';
import type { UTF8DeltaResult } from '@/chats/workflowsession/utf8_delta_buffer';
import { UTF8DeltaBuffer } from '@/chats/workflowsession/utf8_delta_buffer';

/**
 * One model operation's text and thinking streams.
 *
 * The source publishes at most once per animation frame while visible. It
 * does not publish the parent Session store for each streamed chunk.
 */
export class ResponseStreamSource implements MessageStreamSource {
	private version = 0;
	private readonly text = new UTF8DeltaBuffer();
	private readonly thinking = new UTF8DeltaBuffer();
	private readonly listeners = new Set<() => void>();
	private frame: number | undefined;
	private scheduled = false;
	private disposed = false;

	public readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	public readonly getVersionSnapshot = (): number => this.version;
	public readonly getText = (): string => this.text.getText();
	public readonly getThinking = (): string => this.thinking.getText();

	public appendText(offset: number, value: string): UTF8DeltaResult {
		const result = this.text.append(offset, value);
		if (result === 'changed') {
			this.schedulePublish();
		}
		return result;
	}

	public appendThinking(offset: number, value: string): UTF8DeltaResult {
		const result = this.thinking.append(offset, value);
		if (result === 'changed') {
			this.schedulePublish();
		}
		return result;
	}

	public replace(text: string, thinking = ''): void {
		const changed = this.text.getText() !== text || this.thinking.getText() !== thinking;
		this.text.replace(text);
		this.thinking.replace(thinking);
		if (changed) {
			this.schedulePublish();
		}
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		if (this.frame !== undefined && typeof window !== 'undefined') {
			window.cancelAnimationFrame(this.frame);
		}
		this.frame = undefined;
		this.listeners.clear();
	}

	private schedulePublish(): void {
		if (this.disposed || this.scheduled) {
			return;
		}
		this.scheduled = true;

		const flush = () => {
			this.frame = undefined;
			this.scheduled = false;
			if (this.disposed) {
				return;
			}
			this.version += 1;
			for (const listener of this.listeners) {
				listener();
			}
		};

		if (
			typeof window !== 'undefined' &&
			typeof window.requestAnimationFrame === 'function' &&
			(typeof document === 'undefined' || document.visibilityState === 'visible')
		) {
			this.frame = window.requestAnimationFrame(flush);
		} else {
			queueMicrotask(flush);
		}
	}
}
