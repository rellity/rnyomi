/**
 * @jest-environment node
 */
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { toBase64 } from '../../../domain/files/base64';
import { NodeFileSystem } from '../../files/testing/nodeFileSystem';
import type { RnyomiNativeModule } from '../../native/RnyomiNative';
import { NativePageTools } from '../PageTools';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);

async function setup(withNative = true) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rnyomi-pt-'));
  const calls: unknown[][] = [];
  const fetched: string[] = [];
  const native = {
    analyzeImage: async (u: string) => (calls.push(['analyze', u]), { width: 10, height: 20, crop: { left: 0, top: 0, right: 0, bottom: 0 }, background: '#FFFFFF' }),
    sliceImage: async (u: string, d: string, m: number) => (calls.push(['slice', u, d, m]), [{ uri: `${d}/000.png`, width: 10, height: 2048 }]),
    descrambleImage: async (u: string, out: string, c: number, r: number, o: number[]) => (calls.push(['descramble', u, out, c, r, o]), out),
  } as unknown as RnyomiNativeModule;
  const shared: unknown[] = [];
  const tools = new NativePageTools({
    fs: new NodeFileSystem(),
    cacheDir: () => dir,
    fetchBytes: async (req) => (fetched.push(`${req.url} ${JSON.stringify(req.headers ?? {})}`), PNG),
    native: () => (withNative ? native : null),
    share: async (...a) => void shared.push(a),
  });
  return { dir, tools, calls, fetched, shared };
}

describe('reader page tools', () => {
  it('remote pages are fetched once with their headers, then analysed from a cache file', async () => {
    const t = await setup();
    const img = { uri: 'https://img.test/1.png', headers: { Referer: 'https://site.test/' } };
    const a = await t.tools.analyze(img);
    await t.tools.analyze(img);
    expect(a).toMatchObject({ width: 10, background: '#FFFFFF' });
    expect(t.fetched).toEqual(['https://img.test/1.png {"Referer":"https://site.test/"}']);
    const files = await fsp.readdir(t.dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{40}\.png$/);
    expect(t.calls).toEqual([['analyze', `file://${path.join(t.dir, files[0]!)}`]]);
  });

  it('data URIs are decoded; file URIs are used in place; tiles are descrambled first', async () => {
    const t = await setup();
    await t.tools.analyze({ uri: `data:image/png;base64,${toBase64(PNG)}` });
    expect(t.fetched).toEqual([]);
    const files = await fsp.readdir(t.dir);
    expect(new Uint8Array(await fsp.readFile(path.join(t.dir, files[0]!)))).toEqual(PNG);
    await t.tools.analyze({ uri: 'file:///downloads/001.png' });
    expect(t.calls.at(-1)).toEqual(['analyze', 'file:///downloads/001.png']);
    const f = await t.tools.file({ uri: 'file:///d/002.jpg', tiles: { cols: 2, rows: 2, order: [3, 2, 1, 0] } });
    expect(f).toBe('file:///d/002-d.jpg');
    expect(t.calls.at(-1)).toEqual(['descramble', 'file:///d/002.jpg', 'file:///d/002-d.jpg', 2, 2, [3, 2, 1, 0]]);
  });

  it('@req ARC-04 slices are requested at half the decode limit', async () => {
    const t = await setup();
    const s = await t.tools.slices({ uri: 'file:///d/tall.png' });
    expect(s).toHaveLength(1);
    expect(t.calls[0]).toEqual(['slice', 'file:///d/tall.png', 'file:///d/tall-slices', 2048]);
  });

  it('share writes the file and passes its type', async () => {
    const t = await setup();
    expect(await t.tools.share({ uri: 'https://img.test/2' }, 'Page 2')).toBe(true);
    expect(t.shared[0]).toEqual([expect.stringMatching(/^file:\/\/.*\.png$/), 'image/png', 'Page 2']);
  });

  it('without the native module, analysis and slices are unavailable', async () => {
    const t = await setup(false);
    expect(await t.tools.analyze({ uri: 'https://x' })).toBeNull();
    expect(await t.tools.slices({ uri: 'https://x' })).toBeNull();
    expect(t.fetched).toEqual([]);
  });
});
