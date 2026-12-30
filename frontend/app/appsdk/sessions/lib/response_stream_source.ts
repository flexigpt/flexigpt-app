import type { SessionResponseStreamSource } from '@/appsdk/sessions/spec/response_stream';
import type { UTF8DeltaResult } from '@/appsdk/sessions/lib/utf8_delta_buffer';
import { sessionRuntimeDiagnostics } from '@/appsdk/sessions/lib/session_runtime_diagnostics';
import { UTF8DeltaBuffer } from '@/appsdk/sessions/lib/utf8_delta_buffer';

export class ResponseStreamSource implements SessionResponseStreamSource {
	private version = 0;
	private readonly text = new UTF8DeltaBuffer();
	private readonly thinking = new UTF8DeltaBuffer();
	private readonly listeners = new Set<() => void>();
	private frame: number | undefined;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private scheduled = false;
	private disposed = false;

	public readonly subscribe = (listener: () => void): (() => void) => {
		if (this.disposed) {
			return () => {};
		}

		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	public readonly getVersionSnapshot = (): number => this.version;
	public readonly getText = (): string => this.text.getText();
	public readonly getThinking = (): string => this.thinking.getText();

	public appendText(offset: number, value: string): UTF8DeltaResult {
		if (this.disposed) {
			return 'unchanged';
		}
		const result = this.text.append(offset, value);
		if (result === 'changed') {
			this.schedulePublish();
		}
		return result;
	}

	public appendThinking(offset: number, value: string): UTF8DeltaResult {
		if (this.disposed) {
			return 'unchanged';
		}
		const result = this.thinking.append(offset, value);
		if (result === 'changed') {
			this.schedulePublish();
		}
		return result;
	}

	public replace(text: string, thinking = ''): void {
		if (this.disposed) {
			return;
		}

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
		this.cancelScheduledPublish();
		this.listeners.clear();
	}

	private cancelScheduledPublish(): void {
		if (this.frame !== undefined && typeof window !== 'undefined') {
			window.cancelAnimationFrame(this.frame);
		}
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
		}
		this.frame = undefined;
		this.timer = undefined;
		this.scheduled = false;
	}

	private schedulePublish(): void {
		if (this.disposed || this.scheduled) {
			return;
		}
		this.scheduled = true;

		const flush = () => {
			if (!this.scheduled) {
				return;
			}
			this.cancelScheduledPublish();

			if (this.disposed) {
				return;
			}
			this.version += 1;
			sessionRuntimeDiagnostics.count('runtimeResponseStreamPublishes');

			for (const listener of this.listeners) {
				try {
					listener();
				} catch (error) {
					sessionRuntimeDiagnostics.count('runtimeResponseStreamListenerFailures');
					sessionRuntimeDiagnostics.reportError('runtime.response-stream.listener.failed', error);
				}
			}
		};

		if (
			typeof window !== 'undefined' &&
			typeof window.requestAnimationFrame === 'function' &&
			(typeof document === 'undefined' || document.visibilityState === 'visible')
		) {
			this.frame = window.requestAnimationFrame(flush);
			// A visible document can become hidden before its frame runs.
			// This timer publishes local stream state only. It performs no read.
			this.timer = setTimeout(flush, 100);
		} else {
			queueMicrotask(flush);
		}
	}
}
