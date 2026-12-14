import { zipSync } from 'fflate';

import { readZipEntries, readZipEntry, zipStored } from '../../files/zip';
import { chapterDirName, naturalCompare, pageFileName, sanitizeSegment, uniqueChapterDir } from '../paths';

describe('@req DAT-09 path sanitising', () => {
  it('replaces reserved characters, trims, caps at 120 bytes, de-duplicates', () => {
    expect(sanitizeSegment(' ..a/b\\c:d*e?f"g<h>i|j\u0001. ')).toBe('a_b_c_d_e_f_g_h_i_j_');
    expect(sanitizeSegment('...')).toBe('_');
    expect(new TextEncoder().encode(sanitizeSegment('é'.repeat(100))).length).toBeLessThanOrEqual(120);
    expect(chapterDirName({ name: 'Ch 1', scanlator: 'Team' })).toBe('Team_Ch 1');
    expect(chapterDirName({ name: 'Ch 1', scanlator: null })).toBe('Ch 1');
    expect(uniqueChapterDir('Ch 1', 7, ['ch 1'])).toBe('Ch 1_7');
    expect(uniqueChapterDir('Ch 1', 7, ['Ch 2'])).toBe('Ch 1');
  });
  it('page names and natural sort (LOC-02)', () => {
    expect(pageFileName(0, 18, 'png')).toBe('001.png');
    expect(pageFileName(9, 1200, 'jpg')).toBe('0010.jpg');
    expect(['10.jpg', '2.jpg', 'B1.jpg', 'a1.jpg'].sort(naturalCompare)).toEqual(['2.jpg', '10.jpg', 'a1.jpg', 'B1.jpg']);
  });
});

describe('@req LOC-05 zip by entry', () => {
  const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * seed) & 0xff);
  const reader = (z: Uint8Array) => async (o: number, l: number) => z.slice(o, o + l);

  it('round-trips our stored archives', async () => {
    const z = zipStored([
      { name: '001.png', data: bytes(1000, 3) },
      { name: 'ComicInfo.xml', data: new TextEncoder().encode('<x/>') },
    ]);
    const entries = await readZipEntries(reader(z), z.length);
    expect(entries.map((e) => e.name)).toEqual(['001.png', 'ComicInfo.xml']);
    expect(await readZipEntry(reader(z), entries[0]!)).toEqual(bytes(1000, 3));
  });

  it('reads deflated archives made by other tools', async () => {
    const z = zipSync({ 'ch/10.jpg': bytes(5000, 7), 'ch/2.jpg': [bytes(300, 5), { level: 9 }] }, { level: 6 });
    const entries = await readZipEntries(reader(z), z.length);
    const ten = entries.find((e) => e.name === 'ch/10.jpg')!;
    expect(ten.method).toBe(8);
    expect(await readZipEntry(reader(z), ten)).toEqual(bytes(5000, 7));
  });

  it('rejects non-zip data', async () => {
    await expect(readZipEntries(reader(new Uint8Array(40)), 40)).rejects.toThrow('not a zip');
  });
});
