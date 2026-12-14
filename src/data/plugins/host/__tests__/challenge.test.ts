/**
 * @jest-environment node
 */
import type { ChallengeRequest, ChallengeSolver } from '../../../../domain/sources/challenge';
import { DEFAULT_USER_AGENT } from '../../../../domain/sources/userAgent';
import { mockResponse } from '../../testing/mockSite';
import { HttpClient } from '../http';
import { RateLimiter } from '../RateLimiter';

const ctx = (signal?: AbortSignal) => ({ limiter: new RateLimiter({ perSecond: 100, concurrent: 4 }), defaultHeaders: {}, signal });
const CHALLENGE = { status: 503, headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' }, body: '<title>Just a moment...</title>' };

/** A site that challenges until `clear()`; records the User-Agent of every request. */
function site() {
  let cleared = false;
  const uas: string[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    uas.push((init?.headers as Record<string, string>)?.['User-Agent'] ?? '');
    return cleared ? mockResponse(url, { body: 'page' }) : mockResponse(url, CHALLENGE);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, uas, clear: () => (cleared = true) };
}

/** A solver whose WebView "solves" the page by clearing the site, then runs the client's check. */
function solver(onSolve: (req: ChallengeRequest) => void | boolean, available = true): ChallengeSolver & { calls: ChallengeRequest[] } {
  const calls: ChallengeRequest[] = [];
  return {
    calls,
    available: () => available,
    async solve(req) {
      calls.push(req);
      if (onSolve(req) === false) return false;
      return req.solved();
    },
  };
}

describe('@req PLG-21 plugin requests clear challenges in the hidden WebView', () => {
  it('solves with the request User-Agent, checks the page, and sends the request again', async () => {
    const s = site();
    const solve = solver(() => void s.clear());
    const c = new HttpClient({ fetch: s.fetch, allowPrivateNetwork: false, userAgent: () => 'Browser/1', challenges: solve });
    await expect(c.request(ctx(), { url: 'https://s.test/p' })).resolves.toMatchObject({ status: 200, body: 'page' });
    expect(solve.calls).toHaveLength(1);
    expect(solve.calls[0]).toMatchObject({ url: 'https://s.test/p', userAgent: 'Browser/1' });
    // The request, the check after solving, the repeat: all with the WebView's User-Agent.
    expect(s.uas).toEqual(['Browser/1', 'Browser/1', 'Browser/1']);
  });

  it("uses the plugin's own User-Agent header when it sets one, else the default browser one", async () => {
    const s = site();
    const solve = solver(() => void s.clear());
    const c = new HttpClient({ fetch: s.fetch, allowPrivateNetwork: false, userAgent: () => '', challenges: solve });
    await c.request(ctx(), { url: 'https://s.test/p', headers: { 'user-agent': 'Plugin/2' } });
    expect(solve.calls[0]!.userAgent).toBe('Plugin/2');
    const s2 = site();
    const solve2 = solver(() => void s2.clear());
    await new HttpClient({ fetch: s2.fetch, allowPrivateNetwork: false, userAgent: () => '', challenges: solve2 }).request(ctx(), { url: 'https://s.test/p' });
    expect(solve2.calls[0]!.userAgent).toBe(DEFAULT_USER_AGENT);
  });

  it('fails with CHALLENGE (for the visible WebView) when the hidden one cannot clear it', async () => {
    const s = site();
    const solve = solver(() => false);
    const c = new HttpClient({ fetch: s.fetch, allowPrivateNetwork: false, userAgent: () => '', challenges: solve });
    await expect(c.request(ctx(), { url: 'https://s.test/p' })).rejects.toMatchObject({ code: 'CHALLENGE', url: 'https://s.test/p' });
    expect(s.uas).toHaveLength(1);
  });

  it('a check that still sees the challenge does not repeat the request', async () => {
    const s = site();
    const solve = solver(() => undefined); // never clears the site
    const c = new HttpClient({ fetch: s.fetch, allowPrivateNetwork: false, userAgent: () => '', challenges: solve });
    await expect(c.request(ctx(), { url: 'https://s.test/p' })).rejects.toMatchObject({ code: 'CHALLENGE' });
    expect(s.uas).toHaveLength(2); // the request and one check
  });

  it('leaves the error alone without a UI to solve in, or when cancelled', async () => {
    const s = site();
    const offline = solver(() => void s.clear(), false);
    const c = new HttpClient({ fetch: s.fetch, allowPrivateNetwork: false, userAgent: () => '', challenges: offline });
    await expect(c.request(ctx(), { url: 'https://s.test/p' })).rejects.toMatchObject({ code: 'CHALLENGE' });
    expect(offline.calls).toHaveLength(0);

    const ac = new AbortController();
    const cancelling = solver(() => {
      ac.abort();
      return false;
    });
    const c2 = new HttpClient({ fetch: site().fetch, allowPrivateNetwork: false, userAgent: () => '', challenges: cancelling });
    await expect(c2.request(ctx(ac.signal), { url: 'https://s.test/p' })).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});
