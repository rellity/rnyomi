/** DAT-10: persistent cover copies for library series (`files/covers/<sha1(sourceId+url)>.<ext>`). */
import { sha1 } from '@noble/hashes/legacy.js';

import { sniffImageMime } from '../../domain/files/base64';
import { joinPath, type FileSystem } from '../../domain/files/FileSystem';
import { EXT_BY_MIME } from '../../domain/downloads/paths';
import type { SourceGateway } from '../../domain/sources/SourceGateway';
import { bytesToHex, utf8Encode } from '../plugins/host/encoding';
import type { FetchBytes } from '../reader/PageImagePipeline';
import type { LibraryStore } from './LibraryStore';

export class CoverStore {
  constructor(
    private readonly o: { fs: FileSystem; dir: () => string; library: LibraryStore; sources: SourceGateway; fetchBytes: FetchBytes },
  ) {}

  async persist(mangaId: number): Promise<void> {
    const s = this.o.library.getSeries(mangaId);
    if (!s?.coverUrl || !s.inLibrary) return;
    let bytes: Uint8Array;
    if (s.coverUrl.startsWith('file://') || s.coverUrl.startsWith('data:')) return; // already local
    try {
      // Covers are fetched with the source's image headers (e.g. Referer) when available.
      let req: { url: string; headers?: Record<string, string> } = { url: s.coverUrl };
      try {
        req = await this.o.sources.get(s.sourceId).getImageRequest({ imageUrl: s.coverUrl });
      } catch {
        // Source missing or failing: plain request.
      }
      bytes = await this.o.fetchBytes(req);
    } catch {
      return; // offline: keep showing the remote URL
    }
    const mime = sniffImageMime(bytes);
    if (!mime) return;
    const name = `${bytesToHex(sha1(utf8Encode(s.sourceId + s.url)))}.${EXT_BY_MIME[mime] ?? 'img'}`;
    const path = joinPath(this.o.dir(), name);
    await this.o.fs.writeBytes(path, bytes);
    this.o.library.setCoverLocal(mangaId, this.o.fs.uri(path));
  }
}
