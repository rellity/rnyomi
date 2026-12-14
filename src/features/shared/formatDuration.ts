import type { TFunction } from 'i18next';

import { splitDuration } from '../../domain/library/readTime';

/** "< 1 min", "12 min" or "3 h 5 min" (HIS-05). */
export function formatDuration(t: TFunction, ms: number): string {
  const d = splitDuration(ms);
  if (d.under) return t('time.underMinute');
  if (d.hours === 0) return t('time.minutes', { m: d.minutes });
  return t('time.hoursMinutes', { h: d.hours, m: d.minutes });
}
