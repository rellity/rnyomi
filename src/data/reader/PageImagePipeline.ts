/**
 * Page image pipeline (spec 04 §4.6, RDR-09). Plain and tiled images are
 * loaded by the image view straight from the request; XOR/AES-encoded images
 * are fetched here, decoded and handed over as a data URI.
 */
import { sniffImageMime } from '../../domain/files/base64';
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

/** Reads file:// requests from disk instead of the network (MHN-05). */
export const withFileUris =
  (fs: { readBytes(path: string): Promise<Uint8Array> }, inner: FetchBytes): FetchBytes =>
  async (req, signal) => {
    if (!req.url.startsWith('file://')) return inner(req, signal);
    try {
      return await fs.readBytes(decodeURIComponent(req.url.slice('file://'.length)));
    } catch (e) {
      throw new SourceError('NETWORK', e instanceof Error ? e.message : String(e));
    }
  };

/** Detects the image type from magic bytes (RDR-10). */
export const sniffMime = sniffImageMime;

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

  async load(sourceId: string, page: PageInfo, signal?: AbortSignal, onProgress?: (fraction: number) => void): Promise<PageImage> {
    const source = this.sources.get(sourceId);
    const resolved = page.imageUrl
      ? { imageUrl: page.imageUrl, headers: page.headers, transform: page.transform }
      : await source.resolvePage(page, { signal, ...(onProgress ? { onProgress } : {}) });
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
