/** PageFetcher over sources: resolve, request, transform, check the image type (DL-04 step 3, PLG-24). */
import { sniffImageMime } from '../../domain/files/base64';
import type { PageFetcher } from '../../domain/downloads/types';
import { SourceError } from '../../domain/sources/errors';
import type { SourceGateway } from '../../domain/sources/SourceGateway';
import type { PageInfo } from '../../domain/sources/types';
import { decodeTransform, type FetchBytes } from '../reader/PageImagePipeline';

export class SourcePageFetcher implements PageFetcher {
  constructor(
    private readonly sources: SourceGateway,
    private readonly fetchBytes: FetchBytes,
  ) {}

  async fetch(sourceId: string, page: PageInfo, signal?: AbortSignal) {
    const source = this.sources.get(sourceId);
    const resolved = page.imageUrl ? { imageUrl: page.imageUrl, headers: page.headers, transform: page.transform } : await source.resolvePage(page, { signal });
    const req = await source.getImageRequest({ imageUrl: resolved.imageUrl, ...(resolved.headers ? { headers: resolved.headers } : {}) }, { signal });
    let bytes = await this.fetchBytes(req, signal);
    const t = resolved.transform;
    if (t && t.type !== 'tiles') bytes = decodeTransform(t, bytes);
    const mime = sniffImageMime(bytes);
    if (!mime) throw new SourceError('PARSE', 'not an image');
    return { bytes, mime, ...(t?.type === 'tiles' ? { tiles: { cols: t.cols, rows: t.rows, order: t.order } } : {}) };
  }
}
