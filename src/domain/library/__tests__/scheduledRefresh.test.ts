import { InMemorySettings } from '../../settings/testing/InMemorySettings';
import { keepScheduleInSync, runScheduledRefresh, updatesNotification, type RefreshSchedulePort, type UpdateTexts } from '../scheduledRefresh';
import type { LibraryRefreshSummary } from '../SeriesService';

function port(): RefreshSchedulePort & { schedules: [number, boolean, boolean][]; notes: [string, string][] } {
  const schedules: [number, boolean, boolean][] = [];
  const notes: [string, string][] = [];
  return {
    schedules,
    notes,
    schedule: (h, w, c) => (schedules.push([h, w, c]), true),
    notify: (t, x) => void notes.push([t, x]),
  };
}

const texts: UpdateTexts = {
  title: (n) => `${n} new`,
  series: (names, more) => (more ? `${names.join(', ')} +${more}` : names.join(', ')),
};

function summary(updated: [string, number][], extra: Partial<LibraryRefreshSummary> = {}): LibraryRefreshSummary {
  return {
    refreshed: updated.length,
    newChapters: updated.reduce((n, [, a]) => n + a, 0),
    updated: updated.map(([title, n], i) => ({ mangaId: i + 1, title, added: Array.from({ length: n }, (_, k) => k) })),
    failures: [],
    skipped: 0,
    cancelled: false,
    ...extra,
  };
}

describe('@req LIB-11 scheduled library refresh', () => {
  it('schedules from the settings and reschedules on every change', () => {
    const settings = new InMemorySettings();
    const p = port();
    const stop = keepScheduleInSync(settings, p);
    expect(p.schedules).toEqual([[0, true, false]]); // off by default
    settings.set('library.autoRefresh', '12h');
    settings.set('library.autoRefresh.wifiOnly', false);
    settings.set('library.autoRefresh.charging', true);
    settings.set('library.autoRefresh', '1w');
    expect(p.schedules.slice(1)).toEqual([
      [12, true, false],
      [12, false, false],
      [12, false, true],
      [168, false, true],
    ]);
    stop();
    settings.set('library.autoRefresh', 'off');
    expect(p.schedules).toHaveLength(5);
  });

  it('a run refreshes and notifies about new chapters', async () => {
    const settings = new InMemorySettings();
    settings.set('library.autoRefresh', '1d');
    const p = port();
    const result = summary([
      ['One Piece', 2],
      ['Boruto', 1],
    ]);
    const start = jest.fn(async () => result);
    expect(await runScheduledRefresh({ settings, refresher: { start }, port: p, texts })).toBe(result);
    expect(start).toHaveBeenCalledTimes(1);
    expect(p.notes).toEqual([['3 new', 'One Piece (2), Boruto (1)']]);
  });

  it('stays quiet with nothing new, when a refresh is already running, or when cancelled', async () => {
    const settings = new InMemorySettings();
    settings.set('library.autoRefresh', '1d');
    const p = port();
    await runScheduledRefresh({ settings, refresher: { start: async () => summary([]) }, port: p, texts });
    await runScheduledRefresh({ settings, refresher: { start: async () => null }, port: p, texts });
    await runScheduledRefresh({ settings, refresher: { start: async () => summary([['A', 1]], { cancelled: true }) }, port: p, texts });
    expect(p.notes).toEqual([]);
  });

  it('cancels a stale job when the setting is off, without refreshing', async () => {
    const settings = new InMemorySettings();
    const p = port();
    const start = jest.fn(async () => summary([['A', 1]]));
    expect(await runScheduledRefresh({ settings, refresher: { start }, port: p, texts })).toBeNull();
    expect(start).not.toHaveBeenCalled();
    expect(p.schedules).toEqual([[0, false, false]]);
  });

  it('lists a few series and counts the rest', () => {
    const n = updatesNotification(
      summary([
        ['A', 1],
        ['B', 2],
        ['C', 1],
        ['D', 1],
        ['E', 1],
      ]),
      texts,
    );
    expect(n).toEqual({ title: '6 new', text: 'A (1), B (2), C (1) +2' });
    expect(updatesNotification(summary([]), texts)).toBeNull();
  });
});
