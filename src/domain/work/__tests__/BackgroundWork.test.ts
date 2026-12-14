/**
 * @jest-environment node
 */
import type { DownloadRow, DownloaderStatus } from '../../downloads/types';
import type { RefresherState } from '../../library/LibraryRefresher';
import { BackgroundWork, type WorkNoticeState, type WorkPort } from '../BackgroundWork';

function harness(opts: { startOk?: boolean; visible?: boolean } = {}) {
  let status: DownloaderStatus = { running: false, paused: false, waiting: null, active: [], lastError: null };
  let rows: Partial<DownloadRow>[] = [];
  let refresh: RefresherState = { status: 'idle', last: null };
  const ls = { dl: new Set<() => void>(), q: new Set<() => void>(), r: new Set<() => void>() };
  const fire = (k: keyof typeof ls) => ls[k].forEach((l) => l());
  const sub = (k: keyof typeof ls) => (l: () => void) => (ls[k].add(l), () => ls[k].delete(l));
  const calls: string[] = [];
  const notices: WorkNoticeState[] = [];
  let action: (id: string) => void = () => undefined;
  const port: WorkPort = {
    start: (n) => (calls.push('start'), notices.push(n), opts.startOk ?? true),
    update: (n) => (calls.push('update'), void notices.push(n)),
    stop: () => void calls.push('stop'),
    notice: (n) => void calls.push(n ? `notice ${n.title}` : 'notice cleared'),
    onAction: (fn) => ((action = fn), () => undefined),
  };
  const ops: string[] = [];
  let now = 0;
  let visible = opts.visible ?? false;
  let onVisible: (v: boolean) => void = () => undefined;
  const timers: (() => void)[] = [];
  const work = new BackgroundWork({
    port,
    downloads: { getStatus: () => status, subscribe: sub('dl'), pause: () => ops.push('pause'), resume: () => ops.push('resume') },
    queue: { queue: () => rows as DownloadRow[], subscribe: sub('q') },
    refresher: { getState: () => refresh, subscribe: sub('r'), cancel: () => ops.push('cancelRefresh') },
    texts: () => ({
      refreshing: (d, t) => `refresh ${d}/${t}`,
      downloading: (n) => `dl ${n}`,
      waiting: (w) => `wait ${w}`,
      pause: 'Pause',
      cancel: 'Cancel',
      stoppedTitle: 'Paused',
      stoppedText: 'Open to continue',
    }),
    app: { visible: () => visible, subscribe: (fn) => ((onVisible = fn), () => undefined) },
    throttleMs: 1000,
    now: () => now,
    setTimer: (fn) => timers.push(fn),
    clearTimer: () => timers.splice(0),
  });
  return {
    work, calls, notices, ops, timers,
    setStatus: (s: Partial<DownloaderStatus>) => ((status = { ...status, ...s }), fire('dl')),
    setRows: (r: Partial<DownloadRow>[]) => ((rows = r), fire('q')),
    setRefresh: (r: RefresherState) => ((refresh = r), fire('r')),
    tick: (ms: number) => (now += ms),
    action: (id: string) => action(id),
    show: (v: boolean) => ((visible = v), onVisible(v)),
  };
}

const row = (over: Partial<DownloadRow>): Partial<DownloadRow> => ({ seriesTitle: 'S', chapterName: 'Ch 1', pagesDone: 0, pagesTotal: 0, ...over });

describe('@req DL-02 downloads hold a foreground service', () => {
  it('starts with queued work, updates (throttled), stops when the queue drains', async () => {
    const h = harness();
    expect(h.calls).toEqual([]);
    h.setRows([row({ state: 'queued' }), row({ state: 'queued', chapterName: 'Ch 2' })]);
    expect(h.calls).toEqual(['start']);
    expect(h.notices[0]).toMatchObject({ title: 'dl 2', indeterminate: true, actions: [{ id: 'pause', label: 'Pause' }] });
    const idle = h.work.untilIdle();
    h.tick(1500);
    h.setRows([row({ state: 'downloading', pagesDone: 3, pagesTotal: 10 }), row({ state: 'queued' })]);
    expect(h.notices.at(-1)).toMatchObject({ text: 'S – Ch 1', progress: 3, max: 10, indeterminate: false });
    h.tick(100);
    h.setRows([row({ state: 'downloading', pagesDone: 4, pagesTotal: 10 }), row({ state: 'queued' })]);
    expect(h.calls.filter((c) => c === 'update')).toHaveLength(1); // throttled
    expect(h.timers).toHaveLength(1);
    h.timers.shift()!();
    expect(h.notices.at(-1)).toMatchObject({ progress: 4 });
    h.setRows([]);
    expect(h.calls.at(-1)).toBe('stop');
    await expect(idle).resolves.toBeUndefined();
  });

  it('notification actions pause and resume; a paused queue releases the service', () => {
    const h = harness();
    h.setRows([row({ state: 'queued' })]);
    h.action('pause');
    expect(h.ops).toEqual(['pause']);
    h.setStatus({ paused: true });
    expect(h.calls.at(-1)).toBe('stop');
    expect(h.work.busy()).toBe(false);
    h.action('resume');
    expect(h.ops).toEqual(['pause', 'resume']);
  });

  it('shows the waiting reason', () => {
    const h = harness();
    h.setStatus({ waiting: 'network' });
    h.setRows([row({ state: 'queued' })]);
    expect(h.notices[0]).toMatchObject({ text: 'wait network' });
  });

  it('when the OS refuses in the background, waits for the app to be opened instead of retrying on every change', () => {
    const h = harness({ startOk: false });
    h.setRows([row({ state: 'queued' })]);
    h.setRows([row({ state: 'queued' }), row({ state: 'queued' })]);
    expect(h.calls).toEqual(['start']);
    h.show(true);
    expect(h.calls).toEqual(['start', 'start']);
  });

  it('when refused while visible, retries on the next change', () => {
    const h = harness({ startOk: false, visible: true });
    h.setRows([row({ state: 'queued' })]);
    h.setRows([row({ state: 'queued' }), row({ state: 'queued' })]);
    expect(h.calls).toEqual(['start', 'start']);
  });
});

describe('@req DL-02 the platform ending background work (Android 15 daily limit, task manager)', () => {
  it('timeout: pauses downloads, leaves a notice, and resumes when the app is opened', async () => {
    const h = harness();
    h.setRows([row({ state: 'downloading', pagesTotal: 4 })]);
    h.setStatus({ running: true });
    const idle = h.work.untilIdle();
    h.action('timeout');
    await idle;
    expect(h.ops).toEqual(['pause']);
    expect(h.calls).toEqual(['start', 'notice Paused']);
    h.setStatus({ paused: true, running: false });
    h.setStatus({ paused: false }); // e.g. the downloader re-pumps: still blocked while in the background
    expect(h.calls.filter((c) => c === 'start')).toHaveLength(1);
    h.show(true);
    expect(h.ops).toEqual(['pause', 'resume']);
    expect(h.calls.slice(-2)).toEqual(['notice cleared', 'start']);
  });

  it('a queue the user had paused stays paused, with no notice', () => {
    const h = harness();
    h.setRefresh({ status: 'running', progress: { done: 0, total: 3, current: null } });
    h.setStatus({ paused: true });
    h.action('timeout');
    expect(h.ops).toEqual([]);
    expect(h.calls).toEqual(['start']);
    h.show(true);
    expect(h.ops).toEqual([]);
  });

  it('userStop from the task manager also cancels a refresh', () => {
    const h = harness();
    h.setRows([row({ state: 'queued' })]);
    h.setRefresh({ status: 'running', progress: { done: 0, total: 3, current: null } });
    h.action('userStop');
    expect(h.ops).toEqual(['pause', 'cancelRefresh']);
  });

  it('jobStopped (connectivity lost) keeps holding: the system restarts the job', () => {
    const h = harness();
    h.setRows([row({ state: 'queued' })]);
    h.action('jobStopped');
    h.tick(2000);
    h.setRows([row({ state: 'queued' }), row({ state: 'queued' })]);
    expect(h.calls).toEqual(['start', 'update']);
  });
});

describe('@req LIB-09 library refresh holds the service, with Cancel', () => {
  it('refresh progress in the notification; Cancel cancels the refresh', async () => {
    const h = harness();
    h.setRefresh({ status: 'running', progress: { done: 0, total: 0, current: null } });
    expect(h.notices[0]).toMatchObject({ title: 'refresh 0/0', indeterminate: true, actions: [{ id: 'cancelRefresh' }] });
    h.tick(2000);
    h.setRefresh({ status: 'running', progress: { done: 2, total: 5, current: 'Series B' } });
    expect(h.notices.at(-1)).toMatchObject({ title: 'refresh 2/5', text: 'Series B', progress: 2, max: 5 });
    h.action('cancelRefresh');
    expect(h.ops).toEqual(['cancelRefresh']);
    const idle = h.work.untilIdle();
    h.setRefresh({ status: 'idle', last: null });
    expect(h.calls.at(-1)).toBe('stop');
    await idle;
  });

  it('an OS timeout (Android 15 dataSync budget) releases waiters', async () => {
    const h = harness();
    h.setRefresh({ status: 'running', progress: { done: 0, total: 3, current: null } });
    const idle = h.work.untilIdle();
    h.action('timeout');
    await idle;
  });
});
