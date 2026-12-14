/**
 * @jest-environment node
 */
import { cbc } from '@noble/ciphers/aes.js';

import { ChapterLoader } from '../../../domain/reader/pages';
import { FakeSource, FakeSourceGateway } from '../../../domain/sources/testing/FakeSource';
import type { Chapter, Series } from '../../../domain/library/types';
import { bytesToBase64 } from '../../plugins/host/encoding';
import { decodeTransform, PageImagePipeline, sniffMime } from '../PageImagePipeline';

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
