/**
 * SET-07: app lock. While on, rnyomi starts locked, and locks again when it
 * comes back after being in the background for at least `app.lockAfter`. The
 * device's own screen lock unlocks it (biometrics, or PIN, pattern or password).
 */

export const lockDelays = ['immediately', '1m', '5m', '15m', '1h'] as const;
export type LockDelay = (typeof lockDelays)[number];

const DELAY_MS: Record<LockDelay, number> = { immediately: 0, '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': 3_600_000 };

export const lockDelayMs = (d: LockDelay): number => DELAY_MS[d];

/** The device's screen lock, as the lock screen uses it. */
export interface Authenticator {
  /** True when the device has a screen lock (or biometrics) that can unlock rnyomi. */
  available(): Promise<boolean>;
  /** Shows the system prompt; true when the user passed it. */
  authenticate(reason: string): Promise<boolean>;
}

/** Decides when the app is locked. Pure: the UI feeds it app state changes. */
export class AppLock {
  private locked: boolean;
  private backgroundAt: number | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly enabled: () => boolean,
    private readonly delay: () => LockDelay,
    private readonly now: () => number = Date.now,
  ) {
    this.locked = enabled();
  }

  isLocked = (): boolean => this.locked && this.enabled();

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** The app went to the background (or the screen turned off). */
  background(): void {
    if (this.backgroundAt === null) this.backgroundAt = this.now();
  }

  /** The app is in front again: lock if it was away long enough. */
  foreground(): void {
    const at = this.backgroundAt;
    this.backgroundAt = null;
    if (at === null || !this.enabled() || this.locked) return;
    if (this.now() - at >= lockDelayMs(this.delay())) this.set(true);
  }

  unlock(): void {
    this.set(false);
  }

  private set(v: boolean): void {
    if (this.locked === v) return;
    this.locked = v;
    this.listeners.forEach((l) => l());
  }
}
