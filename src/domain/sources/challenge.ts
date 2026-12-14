/**
 * Automatic anti-bot challenge solving for JS plugin requests (PLG-21).
 *
 * The HTTP client asks `solve()` when a response is a challenge page. The app UI
 * (features/shared/ChallengeHost) renders one hidden WebView for the current job,
 * with the request's User-Agent, and reports page loads. The broker keeps asking
 * the job's `solved()` check (the client re-requesting the URL) until it passes or
 * time runs out. Cookies the WebView earns go into Android's shared cookie store,
 * which plugin requests use too. Challenges that need a person (a checkbox) time
 * out here and surface as CHALLENGE, for the visible WebView.
 */

export interface ChallengeJob {
  id: number;
  url: string;
  userAgent: string;
}

export interface ChallengeRequest {
  url: string;
  userAgent: string;
  /** True once the URL no longer answers with a challenge. */
  solved: () => Promise<boolean>;
  signal?: AbortSignal;
}

/** What the HTTP client sees. */
export interface ChallengeSolver {
  /** False when no UI can host the WebView (background work, tests). */
  available(): boolean;
  /** Resolves true when the challenge was cleared and the request is worth repeating. */
  solve(req: ChallengeRequest): Promise<boolean>;
}

/** What the WebView host in the UI sees. */
export interface ChallengeHostPort {
  /** Call while the host is mounted; returns the detach function. */
  attach(): () => void;
  current(): ChallengeJob | null;
  subscribe(listener: () => void): () => void;
  /** The job's page finished loading: check now instead of at the next poll. */
  pageLoaded(id: number): void;
}

export interface ChallengeBrokerOptions {
  /** How long the hidden WebView may take before the user is asked instead. */
  timeoutMs?: number;
  /** Interval between checks while the page works. */
  pollMs?: number;
  /** After a failed attempt, requests to that host skip the hidden WebView this long. */
  cooldownMs?: number;
  now?: () => number;
}

export class ChallengeBroker implements ChallengeSolver, ChallengeHostPort {
  private readonly timeoutMs: number;
  private readonly pollMs: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private hosts = 0;
  private job: ChallengeJob | null = null;
  private nextId = 1;
  private wake: (() => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly inflight = new Map<string, Promise<boolean>>();
  private readonly failedAt = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  constructor(opts: ChallengeBrokerOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? 25_000;
    this.pollMs = opts.pollMs ?? 2_000;
    this.cooldownMs = opts.cooldownMs ?? 120_000;
    this.now = opts.now ?? Date.now;
  }

  // ---- HTTP client side ------------------------------------------------------

  available(): boolean {
    return this.hosts > 0;
  }

  solve(req: ChallengeRequest): Promise<boolean> {
    if (!this.available() || req.signal?.aborted) return Promise.resolve(false);
    let host: string;
    try {
      host = new URL(req.url).host;
    } catch {
      return Promise.resolve(false);
    }
    const failed = this.failedAt.get(host);
    if (failed !== undefined && this.now() - failed < this.cooldownMs) return Promise.resolve(false);
    // Requests to one host share one attempt.
    const running = this.inflight.get(host);
    if (running) return running;
    // One WebView at a time: attempts for other hosts wait their turn.
    const attempt = this.queue.then(() => this.run(req));
    this.queue = attempt.catch(() => undefined);
    const tracked = attempt.then(
      (ok) => {
        if (ok) this.failedAt.delete(host);
        else if (!req.signal?.aborted) this.failedAt.set(host, this.now());
        return ok;
      },
      () => false,
    );
    this.inflight.set(host, tracked);
    void tracked.finally(() => this.inflight.delete(host));
    return tracked;
  }

  // ---- UI side ---------------------------------------------------------------

  attach(): () => void {
    this.hosts++;
    let attached = true;
    return () => {
      if (!attached) return;
      attached = false;
      this.hosts--;
    };
  }

  current(): ChallengeJob | null {
    return this.job;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  pageLoaded(id: number): void {
    if (this.job?.id === id) this.wake?.();
  }

  // ---- internals -------------------------------------------------------------

  private async run(req: ChallengeRequest): Promise<boolean> {
    if (!this.available() || req.signal?.aborted) return false;
    this.job = { id: this.nextId++, url: req.url, userAgent: req.userAgent };
    this.emit();
    const deadline = this.now() + this.timeoutMs;
    try {
      for (;;) {
        await this.wait(Math.max(0, Math.min(this.pollMs, deadline - this.now())), req.signal);
        if (req.signal?.aborted || !this.available()) return false;
        try {
          if (await req.solved()) return true;
        } catch {
          // A failed check (network blip) is not an answer; keep trying until the deadline.
        }
        if (this.now() >= deadline) return false;
      }
    } finally {
      this.job = null;
      this.wake = null;
      this.emit();
    }
  }

  private wait(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        if (this.wake === done) this.wake = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wake = done;
      signal?.addEventListener('abort', done);
    });
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}
