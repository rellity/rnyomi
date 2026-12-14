import type { FetchBytes } from './PageImagePipeline';

/**
 * DL-04 "reuse the image cache": a small LRU of recently fetched image bytes
 * shared by the reader pipeline and the downloader, so downloading a chapter
 * that was just read does not fetch the same pages again. Only GET requests
 * without a body are cached; the key includes the request headers.
 */
export function cachingFetchBytes(inner: FetchBytes, maxBytes = 48 * 1024 * 1024): FetchBytes & { stats: { hits: number; size: () => number } } {
  const entries = new Map<string, Uint8Array>();
  let size = 0;
  const pending = new Map<string, Promise<Uint8Array>>();
  const stats = { hits: 0, size: () => size };
  const fn = async (req: Parameters<FetchBytes>[0], signal?: AbortSignal, onProgress?: (fraction: number) => void) => {
    if ((req.method ?? 'GET') !== 'GET' || req.body != null) return inner(req, signal, onProgress);
    const key = `${req.url}\n${JSON.stringify(Object.entries(req.headers ?? {}).sort())}`;
    const hit = entries.get(key);
    if (hit) {
      onProgress?.(1);
      entries.delete(key);
      entries.set(key, hit); // most recent last
      stats.hits++;
      return hit;
    }
    const running = pending.get(key);
    if (running) {
      stats.hits++;
      return running;
    }
    const p = inner(req, signal, onProgress).finally(() => pending.delete(key));
    pending.set(key, p);
    const bytes = await p;
    if (bytes.byteLength <= maxBytes / 4) {
      entries.set(key, bytes);
      size += bytes.byteLength;
      for (const [k, v] of entries) {
        if (size <= maxBytes) break;
        entries.delete(k);
        size -= v.byteLength;
      }
    }
    return bytes;
  };
  return Object.assign(fn, { stats });
}
