/**
 * DL-02 / LIB-09: keeps downloads and library refresh alive in the background.
 * Watches the downloader and the refresher. While either has work, it holds the
 * platform's background-work slot and releases it when both are idle. On
 * Android 14+ the slot is a user-initiated data transfer job, which has no daily
 * budget. Otherwise it is a dataSync foreground service. Either way there is a
 * progress notification.
 *
 * When the platform ends the slot early, work pauses and a notice asks the user
 * to open the app. Opening it resumes the work and takes the slot again. Two
 * cases end the slot early: Android 15's daily dataSync budget ('timeout') and
 * the user stopping the app from the system task manager ('userStop').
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

/**
 * Notification buttons, plus platform events:
 * - `timeout`: the dataSync budget ran out (or the service was refused);
 * - `userStop`: the user stopped the app from the system task manager;
 * - `jobStopped`: the job lost its constraints and the system will restart it.
 */
export type WorkActionId = 'pause' | 'resume' | 'cancelRefresh' | 'timeout' | 'userStop' | 'jobStopped';

/** Platform side: the job or foreground service. `start` returns false if the OS refused. */
export interface WorkPort {
  start(n: WorkNoticeState): boolean;
  update(n: WorkNoticeState): void;
  stop(): void;
  /** A dismissible notice that outlives the slot (null removes it). */
  notice(n: WorkNoticeState | null): void;
  onAction(fn: (id: string) => void): () => void;
}

/** Whether the app is on screen; the job and service can only be started from there. */
export interface AppVisibility {
  visible(): boolean;
  subscribe(fn: (visible: boolean) => void): () => void;
}

export interface WorkTexts {
  refreshing(done: number, total: number): string;
  downloading(chaptersLeft: number): string;
  waiting(reason: 'storage' | 'network' | 'wifi'): string;
  pause: string;
  cancel: string;
  /** Title and text of the notice shown when the platform stopped the work. */
  stoppedTitle: string;
  stoppedText: string;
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
  /** The platform refused or ended the slot: do not ask again until the app is opened. */
  private blocked = false;
  /** Downloads were paused by us (not the user) when the slot ended. */
  private autoPaused = false;

  constructor(
    private readonly o: {
      port: WorkPort;
      downloads: Downloads;
      queue: Pick<DownloadRepository, 'queue' | 'subscribe'>;
      refresher: Refresher;
      texts: () => WorkTexts;
      app?: AppVisibility;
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
        else if (id === 'timeout' || id === 'userStop') this.stoppedByPlatform(id);
        // 'jobStopped': the system reschedules the job by itself; keep holding.
      }),
    );
    if (o.app) this.unsub.push(o.app.subscribe((v) => v && this.foreground()));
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
        if (this.blocked) return;
        this.holding = this.o.port.start(this.notice());
        // Refused (app not visible, or budget spent): retry when the app is opened, not on every change.
        if (!this.holding && this.o.app && !this.o.app.visible()) this.blocked = true;
        this.lastUpdate = (this.o.now ?? Date.now)();
      } else this.scheduleUpdate();
    } else {
      this.cancelTimer();
      if (this.holding) this.o.port.stop();
      this.released();
    }
  }

  /**
   * The platform ended the slot. Pause downloads so they do not stall halfway
   * in a process that may be frozen, and leave a notice. Opening the app
   * resumes them.
   */
  private stoppedByPlatform(id: 'timeout' | 'userStop'): void {
    this.cancelTimer();
    const s = this.o.downloads.getStatus();
    if (!s.paused && this.busy()) {
      this.o.downloads.pause();
      this.autoPaused = true;
    }
    if (id === 'userStop') this.o.refresher.cancel();
    this.blocked = true;
    const t = this.o.texts();
    if (this.autoPaused) this.o.port.notice({ title: t.stoppedTitle, text: t.stoppedText });
    this.released();
  }

  /** The app came on screen: lift the block, resume what we paused and take the slot again. */
  private foreground(): void {
    this.blocked = false;
    if (this.autoPaused) {
      this.autoPaused = false;
      this.o.port.notice(null);
      this.o.downloads.resume();
    }
    this.evaluate();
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
