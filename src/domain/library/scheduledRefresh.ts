/**
 * LIB-11: the scheduled library refresh. The platform runs it periodically in the
 * background (a JobScheduler job on Android); this module keeps the schedule in
 * line with the settings and turns a refresh summary into a notification.
 */
import type { SettingsService } from '../settings/SettingsService';
import type { LibraryRefreshSummary } from './SeriesService';

export const autoRefreshIntervals = ['off', '6h', '12h', '1d', '2d', '3d', '1w'] as const;
export type AutoRefreshInterval = (typeof autoRefreshIntervals)[number];

const HOURS: Record<AutoRefreshInterval, number> = { off: 0, '6h': 6, '12h': 12, '1d': 24, '2d': 48, '3d': 72, '1w': 168 };

export const intervalHours = (i: AutoRefreshInterval): number => HOURS[i];

export interface RefreshSchedulePort {
  /** Schedules the periodic refresh, or cancels it with hours 0. False when the platform refused. */
  schedule(hours: number, wifiOnly: boolean, charging: boolean): boolean;
  /** Posts (replaces) the "new chapters" notification. */
  notify(title: string, text: string): void;
}

export interface UpdateTexts {
  title(newChapters: number): string;
  /** "A, B and 3 more" style list of series. */
  series(names: string[], more: number): string;
}

const SCHEDULE_KEYS = ['library.autoRefresh', 'library.autoRefresh.wifiOnly', 'library.autoRefresh.charging'] as const;

/** Applies the schedule now and whenever one of its settings changes. Returns the unsubscribe function. */
export function keepScheduleInSync(settings: SettingsService, port: RefreshSchedulePort): () => void {
  const apply = () =>
    port.schedule(
      intervalHours(settings.get('library.autoRefresh')),
      settings.get('library.autoRefresh.wifiOnly'),
      settings.get('library.autoRefresh.charging'),
    );
  apply();
  const unsubs = SCHEDULE_KEYS.map((k) => settings.subscribe(k, apply));
  return () => unsubs.forEach((u) => u());
}

/** The notification for a refresh that found new chapters, or null when it found none. */
export function updatesNotification(summary: LibraryRefreshSummary, texts: UpdateTexts, maxNames = 3): { title: string; text: string } | null {
  if (summary.newChapters <= 0) return null;
  const names = summary.updated.filter((u) => u.added.length > 0).map((u) => `${u.title} (${u.added.length})`);
  return { title: texts.title(summary.newChapters), text: texts.series(names.slice(0, maxNames), Math.max(0, names.length - maxNames)) };
}

/**
 * One scheduled run: refresh the library (unless the schedule was turned off, or
 * a refresh is already running) and notify about new chapters.
 */
export async function runScheduledRefresh(o: {
  settings: SettingsService;
  refresher: { start(): Promise<LibraryRefreshSummary | null> };
  port: RefreshSchedulePort;
  texts: UpdateTexts;
}): Promise<LibraryRefreshSummary | null> {
  if (o.settings.get('library.autoRefresh') === 'off') {
    o.port.schedule(0, false, false); // a stale job: the setting is off
    return null;
  }
  const summary = await o.refresher.start();
  if (!summary || summary.cancelled) return summary;
  const n = updatesNotification(summary, o.texts);
  if (n) o.port.notify(n.title, n.text);
  return summary;
}
