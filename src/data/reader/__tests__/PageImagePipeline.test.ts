/**
 * @jest-environment node
 */
import { cbc } from '@noble/ciphers/aes.js';

import { ChapterLoader } from '../../../domain/reader/pages';
import { FakeSource, FakeSourceGateway } from '../../../domain/sources/testing/FakeSource';
import type { Chapter, Series } from '../../../domain/library/types';
import { isAnimatedImage } from '../../../domain/files/base64';
import { bytesToBase64 } from '../../plugins/host/encoding';
import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as nodePath from 'node:path';

import { NodeFileSystem } from '../../files/testing/nodeFileSystem';
import { PageFileCache } from '../pageFiles';
import { decodeTransform, PageImagePipeline, sniffMime, xhrFetchBytes } from '../PageImagePipeline';

const gw1 = (src: FakeSource) => {
  const g = new FakeSourceGateway();
  g.add(src);
  return g;
};

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);

describe('@req RDR-10 image type sniffing', () => {
  it('detects common formats and rejects unknown bytes', () => {
    expect(sniffMime(PNG)).toBe('image/png');
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
    expect(sniffMime(new Uint8Array([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]))).toBe('image/avif');
    expect(sniffMime(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

/** A 1×1 GIF with `frames` frames, each with a graphic control extension. */
function gif(frames: number, globalTable = false): Uint8Array {
  const out = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, globalTable ? 0x80 : 0, 0, 0];
  if (globalTable) out.push(0, 0, 0, 0xff, 0xff, 0xff); // 2 colours
  out.push(0x21, 0xff, 0x0b, ...Array.from('NETSCAPE2.0', (c) => c.charCodeAt(0)), 0x03, 0x01, 0, 0, 0x00);
  for (let i = 0; i < frames; i++) {
    out.push(0x21, 0xf9, 0x04, 0, 10, 0, 0, 0x00);
    out.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00);
  }
  out.push(0x3b);
  return new Uint8Array(out);
}

/** A VP8X WebP header with the animation flag set or not. */
function webp(animated: boolean): Uint8Array {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0], 8);
  b[20] = animated ? 0x02 : 0x10;
  return b;
}

describe('@req RDR-10 animated pages', () => {
  it('tells animated GIF and WebP from still images', () => {
    expect(isAnimatedImage(gif(1))).toBe(false);
    expect(isAnimatedImage(gif(2))).toBe(true);
    expect(isAnimatedImage(gif(3, true))).toBe(true);
    expect(isAnimatedImage(gif(2).subarray(0, 40))).toBe(false); // cut short
    expect(isAnimatedImage(webp(true))).toBe(true);
    expect(isAnimatedImage(webp(false))).toBe(false);
    expect(isAnimatedImage(PNG)).toBe(false);
  });

  it('the pipeline marks animated pages', async () => {
    const src = new FakeSource({ id: 's' });
    const pipe = new PageImagePipeline(gw1(src), async () => gif(2), { put: async () => 'file:///cache/reader/a.gif' });
    expect(await pipe.load('s', { index: 0, imageUrl: 'https://x.test/a.gif' })).toEqual({ uri: 'file:///cache/reader/a.gif', animated: true });
    const still = new PageImagePipeline(gw1(src), async () => gif(1), { put: async () => 'file:///cache/reader/b.gif' });
    expect(await still.load('s', { index: 0, imageUrl: 'https://x.test/b.gif' })).toEqual({ uri: 'file:///cache/reader/b.gif' });
  });
});

describe('@req PLG-24 image transforms', () => {
  it('xor and aes-cbc decode back to the image', () => {
    const key = new Uint8Array([7, 9, 200]);
    const xored = PNG.map((b, i) => b ^ key[i % 3]!);
    expect(decodeTransform({ type: 'xor', key: bytesToBase64(key) }, xored)).toEqual(PNG);
    const k = new Uint8Array(16).fill(3);
    const iv = new Uint8Array(16).fill(5);
    const enc = cbc(k, iv).encrypt(PNG);
    expect(decodeTransform({ type: 'aes', mode: 'cbc', key: bytesToBase64(k), iv: bytesToBase64(iv) }, enc)).toEqual(PNG);
  });

  it('pipeline: plain → request uri with headers; tiles → tile spec; xor → data uri', async () => {
    const src = new FakeSource({ id: 's' });
    const gw = gw1(src);
    const key = new Uint8Array([1]);
    const pipe = new PageImagePipeline(gw, async () => PNG.map((b) => b ^ 1));
    expect(await pipe.load('s', { index: 0, imageUrl: 'https://x.test/a.png' })).toEqual({ uri: 'https://x.test/a.png' });
    expect(
      await pipe.load('s', { index: 0, imageUrl: 'https://x.test/a.png', transform: { type: 'tiles', cols: 2, rows: 1, order: [1, 0] } }),
    ).toMatchObject({ tiles: { cols: 2, rows: 1, order: [1, 0] } });
    const x = await pipe.load('s', { index: 0, imageUrl: 'https://x.test/a.png', transform: { type: 'xor', key: bytesToBase64(key) } });
    expect(x.uri).toBe(`data:image/png;base64,${bytesToBase64(PNG)}`);
  });
});

describe('@req RDR-07 page list source', () => {
  const series = { id: 1, sourceId: 's', url: '/m' } as Series;
  const chapter = (downloaded: boolean) => ({ id: 1, url: '/c1', downloaded }) as Chapter;

  it('uses the download when complete, without touching the source', async () => {
    const src = new FakeSource({ id: 's' });
    const loader = new ChapterLoader({
      sources: gw1(src),
      images: { load: async () => ({ uri: 'x' }) },
      local: { pages: async () => ['file:///1.png', 'file:///2.png'].map((uri) => ({ key: uri, load: async () => ({ uri }) })) },
    });
    const pages = await loader.pages(series, chapter(true));
    expect(pages.map((p) => p.kind)).toEqual(['local', 'local']);
    expect(src.calls.filter((c) => c.method === 'getPages')).toHaveLength(0);
    expect(await loader.image('s', pages[1]!)).toEqual({ uri: 'file:///2.png' });
  });

  it('falls back to the source otherwise', async () => {
    const src = new FakeSource({ id: 's' });
    const loader = new ChapterLoader({ sources: gw1(src), images: { load: async (_s, p) => ({ uri: p.imageUrl! }) } });
    const pages = await loader.pages(series, chapter(false));
    expect(pages).toHaveLength(5);
    expect(await loader.image('s', pages[2]!)).toEqual({ uri: 'https://fake.test/c1/2.png' });
  });
});

describe('@req RDR-08 preloads download the image itself', () => {
  it('fetches the image request with progress, and hands over a cached file', async () => {
    const src = new FakeSource({ id: 's' });
    const seen: { url: string; headers?: Record<string, string> }[] = [];
    const fetchBytes = async (req: { url: string; headers?: Record<string, string> }, _signal?: AbortSignal, onProgress?: (f: number) => void) => {
      seen.push({ url: req.url, ...(req.headers ? { headers: req.headers } : {}) });
      onProgress?.(0.5);
      onProgress?.(1);
      return PNG;
    };
    const put: string[] = [];
    const files = { put: async (key: string, bytes: Uint8Array) => (put.push(key), expect(bytes).toBe(PNG), 'file:///cache/reader/1.png') };
    const pipe = new PageImagePipeline(gw1(src), fetchBytes, files);
    const progress: number[] = [];
    const img = await pipe.load('s', { index: 0, imageUrl: 'https://x.test/a.png' }, undefined, (f) => progress.push(f));
    expect(img).toEqual({ uri: 'file:///cache/reader/1.png' });
    expect(seen).toEqual([{ url: 'https://x.test/a.png' }]);
    expect(progress).toEqual([0.5, 1]);
    expect(put).toHaveLength(1);
    // Tiled pages keep their tile spec; files a Mihon source already fetched are used as they are.
    expect(await pipe.load('s', { index: 1, imageUrl: 'https://x.test/b.png', transform: { type: 'tiles', cols: 2, rows: 1, order: [1, 0] } })).toEqual({
      uri: 'file:///cache/reader/1.png',
      tiles: { cols: 2, rows: 1, order: [1, 0] },
    });
    expect(await pipe.load('s', { index: 2, imageUrl: 'file:///mihon/p2.png' })).toEqual({ uri: 'file:///mihon/p2.png' });
  });

  it('decoded (XOR/AES) pages go to the file cache too, not into memory as a data URI', async () => {
    const stored: Uint8Array[] = [];
    const files = { put: async (_key: string, bytes: Uint8Array) => (stored.push(bytes), 'file:///cache/reader/x.png') };
    const pipe = new PageImagePipeline(gw1(new FakeSource({ id: 's' })), async () => PNG.map((b) => b ^ 1), files);
    const img = await pipe.load('s', { index: 0, imageUrl: 'https://x.test/a.png', transform: { type: 'xor', key: bytesToBase64(new Uint8Array([1])) } });
    expect(img).toEqual({ uri: 'file:///cache/reader/x.png' });
    expect(stored).toEqual([PNG]);
  });

  it('rejects bytes that are not an image', async () => {
    const pipe = new PageImagePipeline(gw1(new FakeSource({ id: 's' })), async () => new Uint8Array([60, 104, 116, 109, 108]), { put: async () => 'file:///x' });
    await expect(pipe.load('s', { index: 0, imageUrl: 'https://x.test/a.png' })).rejects.toMatchObject({ code: 'PARSE' });
  });

  it('the XMLHttpRequest fetcher reports progress, headers and HTTP errors', async () => {
    class FakeXhr {
      static last: FakeXhr;
      status = 200;
      response: ArrayBuffer = PNG.buffer.slice(0);
      responseType = '';
      headers: Record<string, string> = {};
      onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      constructor() {
        FakeXhr.last = this;
      }
      open() {}
      setRequestHeader(k: string, v: string) {
        this.headers[k] = v;
      }
      send() {
        setTimeout(() => {
          this.onprogress?.({ lengthComputable: true, loaded: 8, total: 16 });
          this.onload?.();
        });
      }
      abort() {
        this.onabort?.();
      }
    }
    const fetchBytes = xhrFetchBytes(FakeXhr as unknown as typeof XMLHttpRequest);
    const progress: number[] = [];
    const bytes = await fetchBytes({ url: 'https://x.test/a.png', headers: { Referer: 'r' } }, undefined, (f) => progress.push(f));
    expect(bytes).toEqual(PNG);
    expect(progress).toEqual([0.5]);
    expect(FakeXhr.last.responseType).toBe('arraybuffer');
    expect(FakeXhr.last.headers).toEqual({ Referer: 'r' });

    const failing = xhrFetchBytes(
      class extends FakeXhr {
        override status = 403;
      } as unknown as typeof XMLHttpRequest,
    );
    await expect(failing({ url: 'https://x.test/a.png' })).rejects.toMatchObject({ code: 'HTTP' });

    const ctl = new AbortController();
    const pending = fetchBytes({ url: 'https://x.test/a.png' }, ctl.signal);
    ctl.abort();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('the page file cache keeps the newest files and empties on start', async () => {
    const dir = nodeFs.mkdtempSync(nodePath.join(os.tmpdir(), 'pages-'));
    const fs = new NodeFileSystem();
    const cache = new PageFileCache(fs, () => nodePath.join(dir, 'reader'), 2);
    const a = await cache.put('a', PNG);
    const b = await cache.put('b', PNG);
    expect(a).toMatch(/^file:\/\/.*\.png$/);
    expect(a).not.toBe(b);
    await cache.put('c', PNG);
    await new Promise((r) => setTimeout(r, 10));
    expect(nodeFs.readdirSync(nodePath.join(dir, 'reader'))).toHaveLength(2);
    expect(nodeFs.existsSync(a.replace('file://', ''))).toBe(false);
    await cache.clear();
    expect(nodeFs.existsSync(nodePath.join(dir, 'reader'))).toBe(false);
    nodeFs.rmSync(dir, { recursive: true, force: true });
  });
});
