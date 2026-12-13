/**
 * @jest-environment node
 */
import { cbc, gcm } from '@noble/ciphers/aes.js';

import { SourceError } from '../../../../domain/sources/errors';
import { mockResponse } from '../../testing/mockSite';
import { aesDecrypt, hashes } from '../crypto';
import { base64ToBytes, bytesToBase64, bytesToHex, decodeBridge, encodeBridge, utf8Decode, utf8Encode } from '../encoding';
import { HtmlStore } from '../html';
import { HttpClient, isChallenge } from '../http';
import { isPrivateHost } from '../netGuard';
import { RateLimiter } from '../RateLimiter';
import { buildUrl, parseUrl, resolveUrl } from '../url';

const hex = (s: string) => Uint8Array.from(s.match(/../g)!.map((b) => parseInt(b, 16)));

describe('@req PLG-23 crypto test vectors', () => {
  it('hashes (RFC 1321, FIPS 180, RFC 4231)', () => {
    expect(hashes.md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(hashes.sha1('abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(hashes.sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hashes.hmacSha256('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });

  const key = hex('2b7e151628aed2a6abf7158809cf4f3c');
  const pt = hex('6bc1bee22e409f96e93d7e117393172a');

  it('AES-CTR (SP 800-38A F.5.2)', () => {
    const out = aesDecrypt({ mode: 'ctr', key, iv: hex('f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff'), data: hex('874d6191b620e3261bef6864990db6ce') });
    expect(bytesToHex(out)).toBe(bytesToHex(pt));
  });

  it('AES-CBC (SP 800-38A F.2.1 first block) with PKCS#7 padding', () => {
    const iv = hex('000102030405060708090a0b0c0d0e0f');
    const ct = cbc(key, iv).encrypt(pt);
    expect(bytesToHex(ct.subarray(0, 16))).toBe('7649abac8119b246cee98e9b12e9197d');
    expect(bytesToHex(aesDecrypt({ mode: 'cbc', key, iv, data: ct }))).toBe(bytesToHex(pt));
  });

  it('AES-GCM with separate or appended tag; a bad tag fails', () => {
    const iv = hex('cafebabefacedbaddecaf888');
    const sealed = gcm(key, iv).encrypt(pt);
    const data = sealed.subarray(0, 16);
    const tag = sealed.subarray(16);
    expect(bytesToHex(aesDecrypt({ mode: 'gcm', key, iv, data: sealed }))).toBe(bytesToHex(pt));
    expect(bytesToHex(aesDecrypt({ mode: 'gcm', key, iv, data, tag }))).toBe(bytesToHex(pt));
    const bad = tag.slice();
    bad[0] = bad[0]! ^ 1;
    expect(() => aesDecrypt({ mode: 'gcm', key, iv, data, tag: bad })).toThrow(SourceError);
  });
});

describe('encoding', () => {
  it('round-trips utf8 including astral characters and base64', () => {
    const s = 'héllo — 漫画 😀';
    expect(utf8Decode(utf8Encode(s))).toBe(s);
    expect(utf8Encode(s)).toEqual(new Uint8Array(Buffer.from(s, 'utf8')));
    const b = utf8Encode(s);
    expect(bytesToBase64(b)).toBe(Buffer.from(s, 'utf8').toString('base64'));
    expect(base64ToBytes(bytesToBase64(b))).toEqual(b);
  });

  it('bridges nested Uint8Array values', () => {
    const v = { a: [new Uint8Array([1, 2, 3])], b: 'x' };
    expect(decodeBridge(JSON.parse(JSON.stringify(encodeBridge(v))))).toEqual(v);
  });
});

describe('@req PLG-22 html', () => {
  const doc = `<html><body>
    <ul id="list"><li class="a">One <b>bold</b></li><li class="b" data-x="/rel">Two</li><li>Three contains</li></ul>
    <div class="card"><span class="t">Has</span></div><div class="card"></div>
  </body></html>`;

  it('selects with CSS level 3 plus :contains and :has', () => {
    const h = new HtmlStore();
    const root = h.parse(doc, 'https://example-comics.test/dir/');
    expect(h.select(root, 'li').map((n) => h.ownText(n))).toEqual(['One', 'Two', 'Three contains']);
    expect(h.select(root, 'li:nth-child(2n+1)')).toHaveLength(2);
    expect(h.select(root, 'li:not(.a)')).toHaveLength(2);
    expect(h.select(root, 'li:contains("contains")')).toHaveLength(1);
    expect(h.select(root, 'div.card:has(span.t)')).toHaveLength(1);
    const b = h.selectFirst(root, 'li.b')!;
    expect(h.attr(b, 'data-x')).toBe('/rel');
    expect(h.absUrl(b, 'data-x')).toBe('https://example-comics.test/rel');
    expect(h.attr(b, 'missing')).toBeNull();
    expect(h.text(h.selectFirst(root, 'li.a')!)).toBe('One bold');
    expect(h.html(h.selectFirst(root, 'li.a')!)).toBe('One <b>bold</b>');
    expect(h.is(b, 'li[data-x]')).toBe(true);
    expect(h.next(h.selectFirst(root, 'li.a')!)).toBe(b);
    expect(h.prev(b)).toBe(h.selectFirst(root, 'li.a'));
    expect(h.children(h.selectFirst(root, '#list')!)).toHaveLength(3);
    expect(h.parent(b)).toBe(h.selectFirst(root, '#list'));
  });

  it('rejects stale handles after clear', () => {
    const h = new HtmlStore();
    const root = h.parse(doc);
    h.clear();
    expect(() => h.select(root, 'li')).toThrow();
  });

  it('parses 1 MB of HTML quickly', () => {
    const big = `<div>${'<div class="card"><a href="/x">t</a><img data-src="/y"></div>'.repeat(17_000)}</div>`;
    expect(big.length).toBeGreaterThan(1_000_000);
    const h = new HtmlStore();
    const t0 = performance.now();
    const root = h.parse(big);
    const ms = performance.now() - t0;
    expect(h.select(root, 'div.card')).toHaveLength(17_000);
    // Spec budget is 150 ms on the reference device; allow headroom for CI machines.
    expect(ms).toBeLessThan(1500);
  });
});

describe('url', () => {
  it('resolves, parses and builds', () => {
    expect(resolveUrl('https://a.test/x/y', '../z?q=1')).toBe('https://a.test/z?q=1');
    expect(parseUrl('https://a.test:8443/p?a=1&a=2&b=%20#h')).toEqual({
      protocol: 'https', host: 'a.test:8443', path: '/p', query: { a: ['1', '2'], b: [' '] }, hash: 'h',
    });
    expect(buildUrl({ base: 'https://a.test', path: '/s', query: { q: 'a b&c', g: ['x', 'y'], e: '', u: undefined }, hash: 'top' })).toBe(
      'https://a.test/s?q=a%20b%26c&g=x&g=y#top',
    );
  });

  it('invalid input is a PLUGIN_ERROR', () => {
    expect(() => parseUrl('not a url')).toThrow(expect.objectContaining({ code: 'PLUGIN_ERROR' }));
  });
});

describe('@req PLG-17 private network guard', () => {
  it.each(['127.0.0.1', '10.1.2.3', '192.168.0.4', '172.16.5.5', '169.254.1.1', '100.64.0.1', 'localhost', 'printer.local', '[::1]', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '[::ffff:a00:1]', '0.0.0.0'])(
    '%s is private',
    (h) => expect(isPrivateHost(h)).toBe(true),
  );
  it.each(['example-comics.test', '8.8.8.8', '172.32.0.1', '2001:db8::1', '100.128.0.1'])('%s is public', (h) => expect(isPrivateHost(h)).toBe(false));

  it('HttpClient refuses private hosts in release and allows them in debug', async () => {
    const fetch = jest.fn(async (u: string) => mockResponse(u, { body: 'ok' })) as unknown as typeof globalThis.fetch;
    const ctx = { limiter: new RateLimiter({ perSecond: 100, concurrent: 4 }), defaultHeaders: {} };
    const release = new HttpClient({ fetch, allowPrivateNetwork: false, userAgent: () => '' });
    await expect(release.request(ctx, { url: 'http://192.168.1.1/' })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(fetch).not.toHaveBeenCalled();
    const debug = new HttpClient({ fetch, allowPrivateNetwork: true, userAgent: () => '' });
    await expect(debug.request(ctx, { url: 'http://192.168.1.1/' })).resolves.toMatchObject({ status: 200, body: 'ok' });
  });
});

describe('@req PLG-19 rate limiter', () => {
  it('runs at most `concurrent` at once and at most `perSecond` starts per second', async () => {
    jest.useFakeTimers({ now: 0 });
    const limiter = new RateLimiter({ perSecond: 10, concurrent: 4 });
    let active = 0;
    let peak = 0;
    const starts: number[] = [];
    const tasks = Array.from({ length: 50 }, () =>
      limiter.run(async () => {
        starts.push(Date.now());
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 50));
        active--;
      }),
    );
    for (let i = 0; i < 200 && starts.length < 50; i++) await jest.advanceTimersByTimeAsync(50);
    await jest.advanceTimersByTimeAsync(100);
    await Promise.all(tasks);
    jest.useRealTimers();
    expect(starts).toHaveLength(50);
    expect(peak).toBeLessThanOrEqual(4);
    for (let i = 10; i < starts.length; i++) expect(starts[i]! - starts[i - 10]!).toBeGreaterThanOrEqual(1000);
  });

  it('a stricter limit is honoured and an aborted waiter leaves the queue', async () => {
    const limiter = new RateLimiter({ perSecond: 1, concurrent: 1 });
    let release!: () => void;
    const first = limiter.run(() => new Promise<void>((r) => (release = r)));
    const ac = new AbortController();
    const second = limiter.run(async () => 'ran', ac.signal);
    ac.abort();
    await expect(second).rejects.toBeDefined();
    release();
    await first;
  });
});

describe('@req PLG-20 http client', () => {
  const ctx = () => ({ limiter: new RateLimiter({ perSecond: 100, concurrent: 4 }), defaultHeaders: { Referer: 'https://s.test/' } });

  it('returns a 404 as a response object and merges headers under per-request ones', async () => {
    const seen: Record<string, string>[] = [];
    const fetch = (async (u: string, init: RequestInit) => {
      seen.push(init.headers as Record<string, string>);
      return mockResponse(u, { status: 404, body: 'gone' });
    }) as unknown as typeof globalThis.fetch;
    const c = new HttpClient({ fetch, allowPrivateNetwork: false, userAgent: () => 'UA/1' });
    const res = await c.request(ctx(), { url: 'https://s.test/x', headers: { Accept: 'text/html' } });
    expect(res).toMatchObject({ status: 404, body: 'gone' });
    expect(seen[0]).toEqual({ Referer: 'https://s.test/', Accept: 'text/html', 'User-Agent': 'UA/1' });
  });

  it('a fetch failure is NETWORK; oversized body is TOO_LARGE; bad JSON is PARSE', async () => {
    const failing = new HttpClient({ fetch: (async () => { throw new TypeError('getaddrinfo ENOTFOUND'); }) as unknown as typeof fetch, allowPrivateNetwork: false, userAgent: () => '' });
    await expect(failing.request(ctx(), { url: 'https://nope.test/' })).rejects.toMatchObject({ code: 'NETWORK' });

    const big = new HttpClient({ fetch: (async (u: string) => mockResponse(u, { headers: { 'content-length': String(25 * 1024 * 1024) } })) as unknown as typeof fetch, allowPrivateNetwork: false, userAgent: () => '' });
    await expect(big.request(ctx(), { url: 'https://s.test/' })).rejects.toMatchObject({ code: 'TOO_LARGE' });

    const notJson = new HttpClient({ fetch: (async (u: string) => mockResponse(u, { body: '<html>' })) as unknown as typeof fetch, allowPrivateNetwork: false, userAgent: () => '' });
    await expect(notJson.request(ctx(), { url: 'https://s.test/', responseType: 'json' })).rejects.toMatchObject({ code: 'PARSE' });
  });

  it('encodes form bodies and returns base64 responses', async () => {
    let body: unknown;
    let headers: Record<string, string> = {};
    const fetch = (async (u: string, init: RequestInit) => {
      body = init.body;
      headers = init.headers as Record<string, string>;
      return mockResponse(u, { body: new Uint8Array([1, 2, 255]) });
    }) as unknown as typeof globalThis.fetch;
    const c = new HttpClient({ fetch, allowPrivateNetwork: false, userAgent: () => '' });
    const res = await c.request(ctx(), { url: 'https://s.test/', method: 'POST', body: { form: { a: '1 2', b: '&' } }, responseType: 'base64' });
    expect(body).toBe('a=1%202&b=%26');
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(res.body).toBe('AQL/');
  });

  it('@req PLG-21 detects challenge pages as CHALLENGE with the url', async () => {
    expect(isChallenge(503, {}, '<title>Just a moment...</title>')).toBe(true);
    expect(isChallenge(200, {}, '<title>Just a moment...</title>')).toBe(false);
    expect(isChallenge(403, { 'cf-mitigated': 'challenge' }, '')).toBe(true);
    const c = new HttpClient({ fetch: (async (u: string) => mockResponse(u, { status: 403, body: '<form id="challenge-form">' })) as unknown as typeof fetch, allowPrivateNetwork: false, userAgent: () => '' });
    await expect(c.request(ctx(), { url: 'https://s.test/p' })).rejects.toMatchObject({ code: 'CHALLENGE', url: 'https://s.test/p' });
  });

  it('cancelling rejects with CANCELLED', async () => {
    const fetch = ((u: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof globalThis.fetch;
    const c = new HttpClient({ fetch, allowPrivateNetwork: false, userAgent: () => '' });
    const ac = new AbortController();
    const p = c.request({ ...ctx(), signal: ac.signal }, { url: 'https://s.test/' });
    ac.abort();
    await expect(p).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});
