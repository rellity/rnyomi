import type { Database } from '../data/db/driver';
import { openExpoDriver } from '../data/db/expoDriver';
import { checkpoint, DB_NAME, initDatabase } from '../data/db/openDatabase';
import { SettingsStore } from '../data/settings/SettingsStore';
import type { Services } from '../features/shared/services';

export type BootResult =
  | { status: 'ready'; db: Database; services: Services }
  | { status: 'failed'; error: unknown; dbPath: string | null };

/**
 * Composition root. Opens the database, runs migrations before any UI reads
 * data (DAT-08) and wires data-layer implementations to domain interfaces.
 */
export function boot(): BootResult {
  let raw: ReturnType<typeof openExpoDriver> | null = null;
  try {
    raw = openExpoDriver(DB_NAME);
    const db = initDatabase(raw);
    return { status: 'ready', db, services: { settings: new SettingsStore(db) } };
  } catch (error) {
    const dbPath = raw?.path ?? null;
    if (raw) {
      try {
        checkpoint(raw); // so an exported copy includes everything committed so far
        raw.close();
      } catch {
        // Best effort: the recovery screen still works with the file as-is.
      }
    }
    return { status: 'failed', error, dbPath };
  }
}
