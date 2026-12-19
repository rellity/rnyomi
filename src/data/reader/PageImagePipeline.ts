/**
 * Page image pipeline (spec 04 §4.6, RDR-09). With a page file cache (RDR-08),
 * plain and tiled images are downloaded here, ahead of being shown, and handed
 * to the image view as local files; without one they load in the image view
 * straight from the request. XOR/AES-encoded images are fetched here, decoded
 * and handed over as a cached file (a data URI only without a file cache).
 */
import { isAnimatedImage, sniffImageMime } from '../../domain/files/base64';
import type { PageImage, PageImageLoader } from '../../domain/reader/pages';
import { SourceError } from '../../domain/sources/errors';
import type { SourceGateway } from '../../domain/sources/SourceGateway';
import type { HttpRequestSpec, ImageTransform, PageInfo } from '../../domain/sources/types';
import { aesDecrypt } from '../plugins/host/crypto';
import { base64ToBytes, bytesToBase64 } from '../plugins/host/encoding';

/** Fetches a request's body; onProgress gets 0..1 when the size is known. */
export type FetchBytes = (req: HttpRequestSpec, signal?: AbortSignal, onProgress?: (fraction: number) => void) => Promise<Uint8Array>;

/** Where downloaded page images are kept for the image view (RDR-08). */
export interface PageFiles {
  /** Stores the bytes and returns a file:// URI for the image view. */
  put(key: string, bytes: Uint8Array): Promise<string>;
}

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

/**
 * Byte fetcher over XMLHttpRequest, which (unlike React Native's fetch) reports
 * download progress (RDR-08).
 */
export const xhrFetchBytes =
  (Xhr: typeof XMLHttpRequest): FetchBytes =>
  (req, signal, onProgress) =>
    new Promise<Uint8Array>((resolve, reject) => {
      if (signal?.aborted) return reject(new SourceError('CANCELLED'));
      const x = new Xhr();
      x.open(req.method ?? 'GET', req.url);
      x.responseType = 'arraybuffer';
      for (const [k, v] of Object.entries(req.headers ?? {})) x.setRequestHeader(k, v);
      const abort = () => x.abort();
      signal?.addEventListener('abort', abort);
      const done = () => signal?.removeEventListener('abort', abort);
      if (onProgress) x.onprogress = (e) => e.lengthComputable && e.total > 0 && onProgress(e.loaded / e.total);
      x.onload = () => {
        done();
        if (x.status < 200 || x.status >= 300) return reject(new SourceError('HTTP', `HTTP ${x.status}`));
        resolve(new Uint8Array(x.response as ArrayBuffer));
      };
      x.onerror = () => {
        done();
        reject(new SourceError('NETWORK', `request to ${req.url} failed`));
      };
      x.onabort = () => {
        done();
        reject(new SourceError('CANCELLED'));
      };
      x.send(typeof req.body === 'string' ? req.body : null);
    });

/** Reads file:// requests from disk instead of the network (MHN-05). */
export const withFileUris =
  (fs: { readBytes(path: string): Promise<Uint8Array> }, inner: FetchBytes): FetchBytes =>
  async (req, signal, onProgress) => {
    if (!req.url.startsWith('file://')) return inner(req, signal, onProgress);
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
    private readonly files?: PageFiles,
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
      const animated = isAnimatedImage(bytes) ? { animated: true } : {};
      // RDR-08: the decoded page goes to the file cache too, rather than staying in memory as a data URI.
      if (this.files) return { uri: await this.files.put(`${sourceId}\n${t.type} ${req.url}\n${typeof req.body === 'string' ? req.body : ''}`, bytes), ...animated };
      return { uri: `data:${mime};base64,${bytesToBase64(bytes)}`, ...animated };
    }
    const tiles = t?.type === 'tiles' ? { tiles: { cols: t.cols, rows: t.rows, order: t.order } } : {};
    // RDR-08: download now, so preloaded pages are really loaded before they are shown.
    if (this.files && /^https?:/i.test(req.url)) {
      const bytes = await this.fetchBytes(req, signal, onProgress);
      if (!sniffMime(bytes)) throw new SourceError('PARSE', 'Unsupported image format');
      const key = `${sourceId}\n${req.method ?? 'GET'} ${req.url}\n${typeof req.body === 'string' ? req.body : ''}`;
      return { uri: await this.files.put(key, bytes), ...tiles, ...(!t && isAnimatedImage(bytes) ? { animated: true } : {}) };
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
