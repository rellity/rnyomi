/**
 * Page image pipeline (spec 04 §4.6, RDR-09). Plain and tiled images are
 * loaded by the image view straight from the request; XOR/AES-encoded images
 * are fetched here, decoded and handed over as a data URI.
 */
import type { PageImage, PageImageLoader } from '../../domain/reader/pages';
import { SourceError } from '../../domain/sources/errors';
import type { SourceGateway } from '../../domain/sources/SourceGateway';
import type { HttpRequestSpec, ImageTransform, PageInfo } from '../../domain/sources/types';
import { aesDecrypt } from '../plugins/host/crypto';
import { base64ToBytes, bytesToBase64 } from '../plugins/host/encoding';

export type FetchBytes = (req: HttpRequestSpec, signal?: AbortSignal) => Promise<Uint8Array>;

/** Default byte fetcher over the platform fetch. */
export const fetchBytesWith =
  (fetchImpl: typeof fetch): FetchBytes =>
  async (req, signal) => {
    let res: Response;
    try {
      res = await fetchImpl(req.url, {
        method: req.method ?? 'GET',
        headers: req.headers,
        body: typeof req.body === 'string' ? req.body : undefined,
        signal,
      });
    } catch (e) {
      if (signal?.aborted) throw new SourceError('CANCELLED');
      throw new SourceError('NETWORK', e instanceof Error ? e.message : String(e));
    }
    if (!res.ok) throw new SourceError('HTTP', `HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };

/** Detects the image type from magic bytes (RDR-10). */
export function sniffMime(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(4, 0x66, 0x74, 0x79, 0x70)) {
    const brand = String.fromCharCode(...b.subarray(8, 12));
    if (brand.startsWith('avi')) return 'image/avif';
    if (brand.startsWith('hei') || brand.startsWith('mif')) return 'image/heif';
  }
  if (at(0, 0xff, 0x0a) || at(0, 0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20)) return 'image/jxl';
  return null;
}

export function decodeTransform(t: ImageTransform, data: Uint8Array): Uint8Array {
  if (t.type === 'xor') {
    const key = base64ToBytes(t.key);
    if (!key.length) throw new SourceError('PLUGIN_ERROR', 'empty xor key');
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) out[i] = data[i]! ^ key[i % key.length]!;
    return out;
  }
  if (t.type === 'aes') return aesDecrypt({ mode: t.mode, key: base64ToBytes(t.key), iv: base64ToBytes(t.iv), data });
  return data;
}

export class PageImagePipeline implements PageImageLoader {
  constructor(
    private readonly sources: SourceGateway,
    private readonly fetchBytes: FetchBytes,
  ) {}

  async load(sourceId: string, page: PageInfo, signal?: AbortSignal): Promise<PageImage> {
    const source = this.sources.get(sourceId);
    const resolved = page.imageUrl
      ? { imageUrl: page.imageUrl, headers: page.headers, transform: page.transform }
      : await source.resolvePage(page, { signal });
    const req = await source.getImageRequest(
      { imageUrl: resolved.imageUrl, ...(resolved.headers ? { headers: resolved.headers } : {}) },
      { signal },
    );
    const t = resolved.transform;
    if (t && t.type !== 'tiles') {
      const bytes = decodeTransform(t, await this.fetchBytes(req, signal));
      const mime = sniffMime(bytes);
      if (!mime) throw new SourceError('PARSE', 'Unsupported image format');
      return { uri: `data:${mime};base64,${bytesToBase64(bytes)}` };
    }
    return {
      uri: req.url,
      ...(req.method && req.method !== 'GET' ? { method: req.method } : {}),
      ...(typeof req.body === 'string' ? { body: req.body } : {}),
      ...(req.headers ? { headers: req.headers } : {}),
      ...(t?.type === 'tiles' ? { tiles: { cols: t.cols, rows: t.rows, order: t.order } } : {}),
    };
  }
}
