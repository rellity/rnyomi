/**
 * Pages of a chapter stored as a folder of images or a ZIP/CBZ archive
 * (downloads DL-04, local source LOC-01/02/05). Archives are read by entry.
 */
import type { PageImage } from '../reader/pages';
import { isImageName, naturalCompare } from '../downloads/paths';
import { sniffImageMime, toBase64 } from './base64';
import { baseName, joinPath, type FileSystem } from './FileSystem';
import { readZipEntries, readZipEntry } from './zip';

export interface StoredPage {
  key: string;
  load: () => Promise<PageImage>;
}

export type Tiles = Record<string, { cols: number; rows: number; order: number[] }>;
export const TILES_FILE = 'tiles.json';

const hidden = (name: string) => name.split('/').some((seg) => seg.startsWith('.') || seg === '__MACOSX');

const dataUri = (bytes: Uint8Array) => {
  const mime = sniffImageMime(bytes);
  if (!mime) throw new Error('Unsupported image format');
  return `data:${mime};base64,${toBase64(bytes)}`;
};

export const isArchive = (path: string) => /\.(cbz|zip)$/i.test(path);

/** LOC-02: images sorted naturally, hidden and non-image entries ignored. */
export async function chapterImages(fs: FileSystem, path: string): Promise<StoredPage[]> {
  if (isArchive(path)) {
    const stat = await fs.stat(path);
    if (!stat) return [];
    const read = (o: number, l: number) => fs.readRange(path, o, l);
    const entries = await readZipEntries(read, stat.size);
    const tilesEntry = entries.find((e) => e.name === TILES_FILE);
    const tiles: Tiles = tilesEntry ? JSON.parse(new TextDecoder().decode(await readZipEntry(read, tilesEntry))) : {};
    return entries
      .filter((e) => !e.name.endsWith('/') && isImageName(e.name) && !hidden(e.name))
      .sort((a, b) => naturalCompare(a.name, b.name))
      .map((e) => ({
        key: `${path}#${e.name}`,
        load: async () => ({ uri: dataUri(await readZipEntry(read, e)), ...(tiles[e.name] ? { tiles: tiles[e.name] } : {}) }),
      }));
  }
  const files = (await fs.list(path)).filter((f) => !f.isDirectory && isImageName(f.name) && !hidden(f.name));
  const tilesPath = joinPath(path, TILES_FILE);
  const tiles: Tiles = (await fs.exists(tilesPath)) ? JSON.parse(await fs.readText(tilesPath)) : {};
  return files
    .sort((a, b) => naturalCompare(a.name, b.name))
    .map((f) => ({ key: f.path, load: async () => ({ uri: fs.uri(f.path), ...(tiles[baseName(f.path)] ? { tiles: tiles[baseName(f.path)] } : {}) }) }));
}
