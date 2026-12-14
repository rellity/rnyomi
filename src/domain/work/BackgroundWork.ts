/**
 * DL-02 / LIB-09: keeps downloads and library refresh alive in the background.
 * Watches the downloader and the refresher; while either has work it holds the
 * platform's background-work slot (an Android foreground service with a
 * progress notification) and releases it when both are idle.
 */
import type { DownloadRepository, DownloaderStatus } from '../downloads/types';
import type { RefresherState } from '../library/LibraryRefresher';

export interface WorkNoticeState {
  title: string;
  text?: string;
  progress?: number;
  max?: number;
  indeterminate?: boolean;
  actions?: { id: WorkActionId; label: string }[];
}

export type WorkActionId = 'pause' | 'resume' | 'cancelRefresh' | 'timeout';

/** Platform side: the foreground service. `start` returns false if the OS refused. */
export interface WorkPort {
  start(n: WorkNoticeState): boolean;
  update(n: WorkNoticeState): void;
  stop(): void;
  onAction(fn: (id: string) => void): () => void;
}

export interface WorkTexts {
  refreshing(done: number, total: number): string;
  downloading(chaptersLeft: number): string;
  waiting(reason: 'storage' | 'network' | 'wifi'): string;
  pause: string;
  cancel: string;
}

interface Downloads {
  getStatus(): DownloaderStatus;
  subscribe(l: () => void): () => void;
  pause(): void;
  resume(): void;
}

interface Refresher {
  getState(): RefresherState;
  subscribe(l: () => void): () => void;
  cancel(): void;
}

export class BackgroundWork {
  private holding = false;
  private idleWaiters: (() => void)[] = [];
  private lastUpdate = 0;
  private pendingTimer: unknown = null;
  private unsub: (() => void)[] = [];

  constructor(
    private readonly o: {
      port: WorkPort;
      downloads: Downloads;
      queue: Pick<DownloadRepository, 'queue' | 'subscribe'>;
      refresher: Refresher;
      texts: () => WorkTexts;
      /** Minimum gap between notification updates. */
      throttleMs?: number;
      now?: () => number;
      setTimer?: (fn: () => void, ms: number) => unknown;
      clearTimer?: (h: unknown) => void;
    },
  ) {
    const on = () => this.evaluate();
    this.unsub.push(o.downloads.subscribe(on), o.queue.subscribe(on), o.refresher.subscribe(on));
    this.unsub.push(
      o.port.onAction((id) => {
        if (id === 'pause') o.downloads.pause();
        else if (id === 'resume') o.downloads.resume();
        else if (id === 'cancelRefresh') o.refresher.cancel();
        else if (id === 'timeout') this.released();
      }),
    );
    this.evaluate();
  }

  /** True while downloads or a refresh need the process to stay alive. */
  busy(): boolean {
    if (this.o.refresher.getState().status === 'running') return true;
    const s = this.o.downloads.getStatus();
    if (s.paused) return false;
    return s.running || this.o.queue.queue().some((r) => r.state === 'queued' || r.state === 'downloading');
  }

  /** Resolves when no work is left (the headless task's lifetime). */
  untilIdle(): Promise<void> {
    if (!this.busy()) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  dispose(): void {
    this.unsub.forEach((u) => u());
    this.cancelTimer();
    if (this.holding) this.o.port.stop();
    this.released();
  }

  notice(): WorkNoticeState {
    const t = this.o.texts();
    const r = this.o.refresher.getState();
    if (r.status === 'running') {
      const { done, total, current } = r.progress;
      return {
        title: t.refreshing(done, total),
        ...(current ? { text: current } : {}),
        progress: done,
        max: total,
        indeterminate: total === 0,
        actions: [{ id: 'cancelRefresh', label: t.cancel }],
      };
    }
    const s = this.o.downloads.getStatus();
    const rows = this.o.queue.queue().filter((x) => x.state === 'queued' || x.state === 'downloading');
    const current = rows.find((x) => x.state === 'downloading');
    const waiting = s.waiting;
    return {
      title: t.downloading(rows.length),
      ...(waiting ? { text: t.waiting(waiting) } : current ? { text: `${current.seriesTitle} – ${current.chapterName}` } : {}),
      progress: current?.pagesDone ?? 0,
      max: current?.pagesTotal ?? 0,
      indeterminate: !current || current.pagesTotal === 0,
      actions: [{ id: 'pause', label: t.pause }],
    };
  }

  private evaluate(): void {
    if (this.busy()) {
      if (!this.holding) {
        this.holding = this.o.port.start(this.notice());
        this.lastUpdate = (this.o.now ?? Date.now)();
      } else this.scheduleUpdate();
    } else {
      this.cancelTimer();
      if (this.holding) this.o.port.stop();
      this.released();
    }
  }

  private released(): void {
    this.holding = false;
    this.idleWaiters.splice(0).forEach((r) => r());
  }

  private scheduleUpdate(): void {
    const gap = this.o.throttleMs ?? 1000;
    const now = (this.o.now ?? Date.now)();
    if (now - this.lastUpdate >= gap) {
      this.lastUpdate = now;
      this.o.port.update(this.notice());
      return;
    }
    if (this.pendingTimer !== null) return;
    const set = this.o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    this.pendingTimer = set(() => {
      this.pendingTimer = null;
      if (this.holding) {
        this.lastUpdate = (this.o.now ?? Date.now)();
        this.o.port.update(this.notice());
      }
    }, gap - (now - this.lastUpdate));
  }

  private cancelTimer(): void {
    if (this.pendingTimer === null) return;
    (this.o.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>)))(this.pendingTimer);
    this.pendingTimer = null;
  }
}
