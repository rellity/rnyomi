/**
 * @jest-environment node
 */
import * as path from 'node:path';
import * as os from 'node:os';
import * as fsp from 'node:fs/promises';

import { joinPath } from '../../../domain/files/FileSystem';
import { zipStored } from '../../../domain/files/zip';
import { LocalSource } from '../../../domain/local/LocalSource';
import { NodeFileSystem } from '../testing/nodeFileSystem';
import { MemSafNode } from '../testing/memorySaf';
import { isSafPath, RoutingFileSystem, SafFileSystem, safLabel, safRoot } from '../safFileSystem';

const TREE = 'content://com.android.externalstorage.documents/tree/primary%3AManga';

function setup() {
  const root = new MemSafNode('Manga', true);
  const saf = new SafFileSystem((uri) => {
    if (uri !== TREE) throw new Error(`unknown tree ${uri}`);
    return root;
  });
  return { root, saf, base: safRoot(TREE) };
}

describe('SAF file system (picked folders)', () => {
  it('paths round-trip and label readably', () => {
    const base = safRoot(TREE);
    expect(isSafPath(base)).toBe(true);
    expect(isSafPath('/data/x')).toBe(false);
    expect(safLabel(joinPath(base, 'downloads'))).toBe('Manga/downloads');
  });

  it('mkdirp, write, list, read, range, rename and remove by display name', async () => {
    const { saf, base, root } = setup();
    const dir = joinPath(base, 'downloads/Src/Series/Ch 1_tmp');
    await saf.mkdirp(dir);
    await saf.writeBytes(joinPath(dir, '001.png'), new Uint8Array([1, 2, 3, 4]));
    await saf.writeBytes(joinPath(dir, '001.png'), new Uint8Array([5, 6, 7, 8])); // overwrite, no duplicate
    await saf.writeText(joinPath(dir, '.complete'), '');
    expect((await saf.list(dir)).map((e) => e.name).sort()).toEqual(['.complete', '001.png']);
    expect(await saf.readBytes(joinPath(dir, '001.png'))).toEqual(new Uint8Array([5, 6, 7, 8]));
    expect(await saf.readRange(joinPath(dir, '001.png'), 1, 2)).toEqual(new Uint8Array([6, 7]));
    await saf.move(dir, joinPath(base, 'downloads/Src/Series/Ch 1'));
    expect(await saf.exists(joinPath(base, 'downloads/Src/Series/Ch 1/001.png'))).toBe(true);
    expect(await saf.exists(dir)).toBe(false);
    expect(saf.uri(joinPath(base, 'downloads/Src/Series/Ch 1/001.png'))).toMatch(/^content:\/\//);
    await saf.remove(joinPath(base, 'downloads'));
    expect(root.children).toEqual([]);
    expect(await saf.freeBytes(base)).toBeNull();
  });

  it('the local source reads series from a picked folder (CBZ by random access)', async () => {
    const { saf, base } = setup();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await saf.writeBytes(joinPath(base, 'Series A/Chapter 1.cbz'), zipStored([{ name: '001.png', data: png }]));
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'rnyomi-saf-'));
    const fs = new RoutingFileSystem(new NodeFileSystem(), saf);
    const local = new LocalSource(fs, () => [tmp, base]);
    const popular = await local.getPopular(1);
    expect(popular.items.map((m) => m.title)).toEqual(['Series A']);
    const chapters = await local.getChapters(popular.items[0]!);
    expect(chapters).toHaveLength(1);
    const pages = await local.storedPages(chapters[0]!.url);
    expect(pages).toHaveLength(1);
    expect((await pages![0]!.load()).uri).toMatch(/^data:image\/png;base64,/);
  });

  it('the router refuses moves across storage kinds', async () => {
    const { saf, base } = setup();
    const fs = new RoutingFileSystem(new NodeFileSystem(), saf);
    await expect(fs.move('/tmp/x', joinPath(base, 'x'))).rejects.toThrow(/between storage/);
  });
});
