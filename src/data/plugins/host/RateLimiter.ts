/**
 * Per-source request limiter (PLG-19): at most `concurrent` requests in flight
 * and `perSecond` request starts in any rolling one-second window. Requests
 * over the limit wait in FIFO order; they are never failed.
 */
export interface RateLimit {
  perSecond: number;
  concurrent: number;
}

export const DEFAULT_RATE_LIMIT: RateLimit = { perSecond: 10, concurrent: 4 };

export class RateLimiter {
  private active = 0;
  private starts: number[] = [];
  private queue: { resolve: () => void; reject: (e: unknown) => void; signal?: AbortSignal }[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly limit: RateLimit,
    private readonly now: () => number = Date.now,
  ) {}

  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal);
    try {
      return await task();
    } finally {
      this.active--;
      this.pump();
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, signal };
      this.queue.push(entry);
      signal?.addEventListener(
        'abort',
        () => {
          const i = this.queue.indexOf(entry);
          if (i >= 0) {
            this.queue.splice(i, 1);
            reject(signal.reason);
          }
        },
        { once: true },
      );
      this.pump();
    });
  }

  private pump(): void {
    while (this.queue.length && this.active < this.limit.concurrent) {
      const t = this.now();
      this.starts = this.starts.filter((s) => t - s < 1000);
      if (this.starts.length >= this.limit.perSecond) {
        if (!this.timer) {
          const wait = 1000 - (t - this.starts[0]!) + 1;
          this.timer = setTimeout(() => {
            this.timer = null;
            this.pump();
          }, wait);
        }
        return;
      }
      const next = this.queue.shift()!;
      this.active++;
      this.starts.push(t);
      next.resolve();
    }
  }
}
