import { AppLock, type LockDelay } from '../appLock';

function lock(enabled: boolean, delay: LockDelay = 'immediately') {
  let now = 0;
  const o = { enabled, delay };
  const l = new AppLock(() => o.enabled, () => o.delay, () => now);
  return { l, o, at: (t: number) => (now = t) };
}

describe('@req SET-07 app lock timing', () => {
  it('starts locked when on, and never locks when off', () => {
    expect(lock(true).l.isLocked()).toBe(true);
    const off = lock(false);
    expect(off.l.isLocked()).toBe(false);
    off.l.background();
    off.l.foreground();
    expect(off.l.isLocked()).toBe(false);
  });

  it('locks again after the delay in the background', () => {
    const { l, at } = lock(true, '5m');
    l.unlock();
    const seen: boolean[] = [];
    l.subscribe(() => seen.push(l.isLocked()));
    at(1000);
    l.background();
    at(1000 + 4 * 60_000);
    l.foreground();
    expect(l.isLocked()).toBe(false);
    l.background();
    at(1000 + 4 * 60_000 + 5 * 60_000);
    l.foreground();
    expect(l.isLocked()).toBe(true);
    expect(seen).toEqual([true]);
  });

  it('immediately means any trip to the background', () => {
    const { l, at } = lock(true);
    l.unlock();
    l.background();
    at(1);
    l.foreground();
    expect(l.isLocked()).toBe(true);
  });

  it('a second background event keeps the first time; foreground without background does nothing', () => {
    const { l, at } = lock(true, '1m');
    l.unlock();
    l.foreground();
    expect(l.isLocked()).toBe(false);
    at(0);
    l.background();
    at(50_000);
    l.background();
    at(61_000);
    l.foreground();
    expect(l.isLocked()).toBe(true);
  });

  it('turning it off unlocks', () => {
    const { l, o } = lock(true);
    o.enabled = false;
    expect(l.isLocked()).toBe(false);
  });
});
