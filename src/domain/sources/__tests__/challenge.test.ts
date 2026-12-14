import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ChallengeBroker, type ChallengeRequest } from '../challenge';
import { DEFAULT_USER_AGENT, effectiveUserAgent } from '../userAgent';

const tick = () => new Promise((r) => setTimeout(r, 0));

function request(url: string, answers: boolean[], extra: Partial<ChallengeRequest> = {}) {
  const calls = { checks: 0 };
  const req: ChallengeRequest = {
    url,
    userAgent: 'UA',
    solved: async () => answers[calls.checks++] ?? false,
    ...extra,
  };
  return { req, calls };
}

describe('@req PLG-21 automatic challenge solving', () => {
  it('does nothing while no UI can host the WebView', async () => {
    const b = new ChallengeBroker({ pollMs: 1, timeoutMs: 50 });
    const { req, calls } = request('https://a.test/x', [true]);
    expect(b.available()).toBe(false);
    expect(await b.solve(req)).toBe(false);
    expect(calls.checks).toBe(0);
    expect(b.current()).toBeNull();
  });

  it('shows a job to the host and resolves once the check passes', async () => {
    const b = new ChallengeBroker({ pollMs: 5, timeoutMs: 1000 });
    const detach = b.attach();
    const seen: (string | undefined)[] = [];
    b.subscribe(() => seen.push(b.current()?.url));
    const { req, calls } = request('https://a.test/x', [false, true]);
    const result = b.solve(req);
    await tick();
    expect(b.current()).toMatchObject({ url: 'https://a.test/x', userAgent: 'UA' });
    expect(await result).toBe(true);
    expect(calls.checks).toBe(2);
    expect(b.current()).toBeNull();
    expect(seen).toEqual(['https://a.test/x', undefined]);
    detach();
    expect(b.available()).toBe(false);
  });

  it('checks as soon as the page reports a load', async () => {
    const b = new ChallengeBroker({ pollMs: 60_000, timeoutMs: 120_000 });
    b.attach();
    const { req, calls } = request('https://a.test/x', [true]);
    const result = b.solve(req);
    await tick();
    b.pageLoaded(b.current()!.id + 1); // another job's page: ignored
    await tick();
    expect(calls.checks).toBe(0);
    b.pageLoaded(b.current()!.id);
    expect(await result).toBe(true);
    expect(calls.checks).toBe(1);
  });

  it('shares one attempt between requests to a host, and queues other hosts', async () => {
    const b = new ChallengeBroker({ pollMs: 5, timeoutMs: 1000 });
    b.attach();
    const one = request('https://a.test/1', [true]);
    const two = request('https://a.test/2', [true]);
    const other = request('https://b.test/1', [true]);
    const urls: string[] = [];
    b.subscribe(() => b.current() && urls.push(b.current()!.url));
    expect(await Promise.all([b.solve(one.req), b.solve(two.req), b.solve(other.req)])).toEqual([true, true, true]);
    expect(two.calls.checks).toBe(0);
    expect(urls).toEqual(['https://a.test/1', 'https://b.test/1']);
  });

  it('gives up after the timeout and skips that host for the cooldown', async () => {
    let now = 0;
    const b = new ChallengeBroker({ pollMs: 5, timeoutMs: 20, cooldownMs: 1000, now: () => now });
    b.attach();
    const slow = request('https://a.test/x', []);
    const result = b.solve(slow.req);
    // Time only moves when the test says so: let a few checks fail, then pass the deadline.
    await new Promise((r) => setTimeout(r, 30));
    now = 25;
    expect(await result).toBe(false);
    const again = request('https://a.test/y', [true]);
    expect(await b.solve(again.req)).toBe(false);
    expect(again.calls.checks).toBe(0);
    now = 2000;
    expect(await b.solve(again.req)).toBe(true);
  });

  it('stops when the request is cancelled, without a cooldown', async () => {
    const b = new ChallengeBroker({ pollMs: 60_000, timeoutMs: 120_000, cooldownMs: 1000 });
    b.attach();
    const ac = new AbortController();
    const result = b.solve(request('https://a.test/x', [true], { signal: ac.signal }).req);
    await tick();
    ac.abort();
    expect(await result).toBe(false);
    expect(b.current()).toBeNull();
    // No cooldown: the next request to that host is solved again.
    const next = b.solve(request('https://a.test/y', [true]).req);
    await tick();
    b.pageLoaded(b.current()!.id);
    expect(await next).toBe(true);
  });
});

describe('@req PLG-18 user agent', () => {
  it('defaults to a browser User-Agent, the one Mihon sources send', () => {
    expect(effectiveUserAgent('')).toBe(DEFAULT_USER_AGENT);
    expect(effectiveUserAgent('  ')).toBe(DEFAULT_USER_AGENT);
    expect(effectiveUserAgent('Custom/1')).toBe('Custom/1');
    const kotlin = readFileSync(
      join(__dirname, '../../../../modules/rnyomi-mihon/android/src/main/java/eu/kanade/tachiyomi/network/NetworkHelper.kt'),
      'utf8',
    );
    expect(kotlin.replace(/\s+/g, ' ')).toContain(`DEFAULT_USER_AGENT = "${DEFAULT_USER_AGENT}"`);
  });
});
