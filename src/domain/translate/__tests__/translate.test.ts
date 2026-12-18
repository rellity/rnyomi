import { imageDimensions } from '../../files/base64';
import { claudeResizedSize, toPageBox } from '../coords';
import { fitFontSize, imageRect } from '../layout';
import { contextText, extractJson, mergeGlossary, readReply } from '../prompt';

describe('@req TRN-03 coordinates', () => {
  it('resizes like the API (vision-coordinates examples)', () => {
    // Standard tier (1568 px, 1568 tokens).
    expect(claudeResizedSize(1920, 1080, 1568, 1568)).toEqual({ width: 1456, height: 819 });
    expect(claudeResizedSize(1075, 1520, 1568, 1568)).toEqual({ width: 924, height: 1307 });
    // High-resolution tier (the default here).
    expect(claudeResizedSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(claudeResizedSize(2000, 1500)).toEqual({ width: 2000, height: 1500 });
    expect(claudeResizedSize(3840, 2160)).toEqual({ width: 2576, height: 1449 });
    expect(claudeResizedSize(1000, 1500)).toEqual({ width: 1000, height: 1500 });
  });

  it('scales boxes back to the page and clamps them inside', () => {
    const seen = { width: 1000, height: 1500 };
    const page = { width: 2000, height: 3000 };
    expect(toPageBox({ x: 100, y: 200, width: 50, height: 60 }, seen, page)).toEqual({ x: 200, y: 400, width: 100, height: 120 });
    expect(toPageBox({ x: -10, y: 1400, width: 2000, height: 500 }, seen, page)).toEqual({ x: 0, y: 2800, width: 2000, height: 200 });
  });

  it('reads sizes from PNG, GIF, WebP and JPEG headers', () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    png.set([0, 0, 3, 0x20], 16); // 800
    png.set([0, 0, 4, 0xb0], 20); // 1200
    expect(imageDimensions(png)).toEqual({ width: 800, height: 1200 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0x03, 0xb0, 0x04]);
    expect(imageDimensions(gif)).toEqual({ width: 800, height: 1200 });
    const webp = new Uint8Array(30);
    webp.set([0x52, 0x49, 0x46, 0x46], 0);
    webp.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8);
    webp.set([799 & 0xff, 799 >> 8, 0, 1199 & 0xff, 1199 >> 8, 0], 24);
    expect(imageDimensions(webp)).toEqual({ width: 800, height: 1200 });
    // SOI, an APP0 segment, then SOF0 with height 1200, width 800.
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x04, 0xb0, 0x03, 0x20, 3, 0, 0, 0]);
    expect(imageDimensions(jpeg)).toEqual({ width: 800, height: 1200 });
    expect(imageDimensions(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('@req TRN-02 prompt and reply', () => {
  const sent = [
    { number: 1, index: 4, seen: { width: 500, height: 750 }, size: { width: 1000, height: 1500 } },
    { number: 2, index: 5, seen: { width: 500, height: 750 }, size: { width: 1000, height: 1500 } },
  ];

  it('reads regions per page, scaled, and drops unusable ones; skipped pages have none', () => {
    const r = readReply(
      {
        pages: [
          {
            page: 1,
            regions: [
              { x: 10, y: 20, width: 100, height: 50, kind: 'speech', original: 'こんにちは', translation: 'Hello' },
              { x: 10, y: 20, width: 0, height: 50, kind: 'speech', original: 'x', translation: 'gone' },
              { x: 10, y: 20, width: 10, height: 10, kind: 'weird', original: 'y', translation: '  ' },
              { x: 1, y: 2, width: 3, height: 4, kind: 'weird', original: 'z', translation: 'Kept as speech' },
            ],
          },
          { page: 9, regions: [] },
        ],
        glossary: [{ source: '田中', target: 'Tanaka', note: 'hero' }, { source: '', target: 'x', note: '' }],
        summary: ' A boy meets a cat. ',
      },
      sent,
    );
    expect(r.pages.get(4)!.regions).toEqual([
      { box: { x: 20, y: 40, width: 200, height: 100 }, kind: 'speech', original: 'こんにちは', translation: 'Hello' },
      { box: { x: 2, y: 4, width: 6, height: 8 }, kind: 'speech', original: 'z', translation: 'Kept as speech' },
    ]);
    expect(r.pages.get(5)).toEqual({ width: 1000, height: 1500, regions: [] });
    expect(r.glossary).toEqual([{ source: '田中', target: 'Tanaka', note: 'hero' }]);
    expect(r.summary).toBe('A boy meets a cat.');
    expect(() => readReply({ nope: true }, sent)).toThrow(expect.objectContaining({ reason: 'parse' }));
  });

  it('finds JSON inside text or a code fence', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('Here you go:\n```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(() => extractJson('sorry')).toThrow(expect.objectContaining({ reason: 'parse' }));
  });

  it('merges the glossary by source, corrections win, and keeps the newest', () => {
    const old = [
      { source: 'A', target: 'Ay', note: '' },
      { source: 'B', target: 'Bee', note: '' },
    ];
    expect(mergeGlossary(old, [{ source: 'B', target: 'Bea', note: 'fixed' }, { source: 'C', target: 'Cee', note: '' }])).toEqual([
      { source: 'A', target: 'Ay', note: '' },
      { source: 'B', target: 'Bea', note: 'fixed' },
      { source: 'C', target: 'Cee', note: '' },
    ]);
    expect(mergeGlossary(old, [{ source: 'C', target: 'Cee', note: '' }], 2).map((g) => g.source)).toEqual(['B', 'C']);
  });

  it('puts the series, glossary, summary and earlier dialogue in the context', () => {
    const text = contextText({
      title: 'Neko',
      description: 'A cat story',
      chapter: 'Chapter 3',
      memory: { glossary: [{ source: '田中', target: 'Tanaka', note: 'hero' }], summary: 'They met.' },
      previous: [{ original: 'やあ', translation: 'Hi' }],
    });
    for (const part of ['Series: Neko', 'A cat story', 'Chapter: Chapter 3', '田中 → Tanaka (hero)', 'Story so far: They met.', 'やあ → Hi']) {
      expect(text).toContain(part);
    }
  });
});

describe('@req TRN-04 fitting text', () => {
  it('picks the largest font that wraps into the box', () => {
    expect(fitFontSize('Hi', 200, 100)).toBe(22);
    const small = fitFontSize('This is a much longer line of dialogue that has to wrap several times', 80, 60);
    expect(small).toBeLessThan(14);
    expect(small).toBeGreaterThanOrEqual(7);
    expect(fitFontSize('x'.repeat(500), 20, 20)).toBe(7);
  });

  it('places the image for each fit mode', () => {
    expect(imageRect(1000, 1500, 300, 600, 'contain')).toEqual({ left: 0, top: 75, width: 300, height: 450 });
    expect(imageRect(1000, 1500, 300, 600, 'cover')).toEqual({ left: -50, top: 0, width: 400, height: 600 });
    expect(imageRect(100, 150, 300, 600, 'center')).toEqual({ left: 100, top: 225, width: 100, height: 150 });
  });
});
