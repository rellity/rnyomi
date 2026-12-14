/** HIS-05: whole hours and minutes of a reading time, for display. Under a minute is reported as `under`. */
export function splitDuration(ms: number): { under: boolean; hours: number; minutes: number } {
  const total = Math.floor(Math.max(0, ms) / 60_000);
  return { under: total < 1, hours: Math.floor(total / 60), minutes: total % 60 };
}
