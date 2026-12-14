/**
 * @jest-environment node
 */
import { cachingFetchBytes } from '../byteCache';

describe('@req DL-04 fetched page bytes are reused', () => {
  it('second GET with the same headers is served from memory; POST is not cached', async () => {
    const calls: string[] = [];
    const f = cachingFetchBytes(async (req) => {
      calls.push(`${req.method ?? 'GET'} ${req.url}`);
      return new Uint8Array(10);
    }, 100);
    await f({ url: 'u1', headers: { Referer: 'r' } });
    await f({ url: 'u1', headers: { Referer: 'r' } });
    await f({ url: 'u1', headers: { Referer: 'other' } });
    await f({ url: 'u1', method: 'POST', body: 'x' });
    await f({ url: 'u1', method: 'POST', body: 'x' });
    expect(calls).toEqual(['GET u1', 'GET u1', 'POST u1', 'POST u1']);
    expect(f.stats.hits).toBe(1);
  });

  it('concurrent requests share one fetch; evicts least recently used past the limit', async () => {
    let n = 0;
    const f = cachingFetchBytes(async () => {
      n++;
      return new Uint8Array(25);
    }, 100);
    await Promise.all([f({ url: 'a' }), f({ url: 'a' })]);
    expect(n).toBe(1);
    await f({ url: 'b' });
    await f({ url: 'a' }); // touch a
    await f({ url: 'c' });
    await f({ url: 'd' });
    await f({ url: 'e' }); // 125 > 100: evicts b, the least recently used
    expect(f.stats.size()).toBe(100);
    await f({ url: 'a' });
    expect(n).toBe(5);
    await f({ url: 'b' });
    expect(n).toBe(6);
  });

  it('errors are not cached', async () => {
    let fail = true;
    const f = cachingFetchBytes(async () => {
      if (fail) throw new Error('x');
      return new Uint8Array(1);
    });
    await expect(f({ url: 'a' })).rejects.toThrow('x');
    fail = false;
    await expect(f({ url: 'a' })).resolves.toHaveLength(1);
  });
});
