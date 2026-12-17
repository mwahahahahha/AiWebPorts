// Typed main-thread client for the Wireshark worker. Calls are serialized so
// the single Wireshark session never receives overlapping dissections.

export type EngineEvent =
  | { event: 'status'; message: string }
  | { event: 'ready'; version: string; columns: string[]; protocolCount: number }
  | { event: 'error'; message: string };

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

export class EngineClient {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(event: EngineEvent) => void>();
  private broken = false;

  constructor() {
    this.worker = new Worker(new URL('./wiregasm.worker.ts', import.meta.url), {
      type: 'module',
      name: 'wireshark-engine',
    });
    this.worker.onmessage = (event: MessageEvent) => {
      const data = event.data as Record<string, unknown> | null;
      if (!data) return;
      if (typeof data.event === 'string') {
        this.emit(data as unknown as EngineEvent);
        return;
      }
      const id = Number(data.id);
      const waiter = this.pending.get(id);
      if (!waiter) return;
      this.pending.delete(id);
      if (typeof data.error === 'string') waiter.reject(new Error(data.error));
      else waiter.resolve(data.result);
    };
    this.worker.onerror = (event: ErrorEvent) => {
      this.broken = true;
      const message = event.message || 'The Wireshark worker failed to start.';
      this.emit({ event: 'error', message });
      for (const waiter of this.pending.values()) waiter.reject(new Error(message));
      this.pending.clear();
    };
  }

  onEvent(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: EngineEvent) {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        /* a listener failure must not break the engine channel */
      }
    }
  }

  call<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
    if (this.broken) return Promise.reject(new Error('The Wireshark engine is not available.'));
    const run = () =>
      new Promise<unknown>((resolve, reject) => {
        const id = ++this.seq;
        this.pending.set(id, { resolve, reject });
        this.worker.postMessage({ id, method, args });
      });
    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined
    );
    return next as Promise<T>;
  }

  init(engineBaseUrl: string) {
    return this.call<{ version: string; columns: string[]; protocolCount: number }>('init', engineBaseUrl);
  }

  terminate() {
    this.worker.terminate();
    for (const waiter of this.pending.values()) waiter.reject(new Error('Engine terminated.'));
    this.pending.clear();
  }
}
