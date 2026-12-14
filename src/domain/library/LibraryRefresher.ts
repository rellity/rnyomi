/** Runs one library refresh at a time and exposes its progress (LIB-08/09/10). */
import type { LibraryRefreshSummary, RefreshProgress, SeriesService } from './SeriesService';

export type RefresherState =
  | { status: 'idle'; last: LibraryRefreshSummary | null }
  | { status: 'running'; progress: RefreshProgress };

export class LibraryRefresher {
  private state: RefresherState = { status: 'idle', last: null };
  private listeners = new Set<() => void>();
  private controller: AbortController | null = null;

  constructor(
    private readonly series: SeriesService,
    private readonly skipCompleted: () => boolean,
    /** Called after each refresh (auto-download, LIB-10). */
    private readonly onSummary?: (summary: LibraryRefreshSummary) => void,
  ) {}

  getState = (): RefresherState => this.state;

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(s: RefresherState) {
    this.state = s;
    this.listeners.forEach((l) => l());
  }

  /** Starts a refresh unless one is running; resolves with its summary. */
  async start(ids?: number[]): Promise<LibraryRefreshSummary | null> {
    if (this.state.status === 'running') return null;
    const ac = new AbortController();
    this.controller = ac;
    this.set({ status: 'running', progress: { done: 0, total: 0, current: null } });
    const summary = await this.series.refreshLibrary({
      skipCompleted: this.skipCompleted(),
      signal: ac.signal,
      ids,
      onProgress: (progress) => this.set({ status: 'running', progress }),
    });
    this.controller = null;
    this.set({ status: 'idle', last: summary });
    this.onSummary?.(summary);
    return summary;
  }

  cancel(): void {
    this.controller?.abort();
  }
}
