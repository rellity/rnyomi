/**
 * @jest-environment node
 */
import {
  autoBackground,
  brightnessOverlay,
  clampPan,
  colorFilterOverlay,
  croppedLayout,
  displayItems,
  edgeSwipe,
  itemOfPage,
  NO_CROP,
  needsSlicing,
  pageFilters,
  panLimits,
  volumeAction,
  zoomAt,
} from '../display';

describe('dual-page split (reader.dualPageSplit)', () => {
  const sizes = new Map([
    [0, { w: 800, h: 1200 }],
    [1, { w: 1600, h: 1200 }],
  ]);
  it('splits spreads in reading order; unknown sizes stay whole', () => {
    expect(displayItems(3, sizes, true, false)).toEqual([{ page: 0 }, { page: 1, half: 'left' }, { page: 1, half: 'right' }, { page: 2 }]);
    expect(displayItems(3, sizes, true, true)).toEqual([{ page: 0 }, { page: 1, half: 'right' }, { page: 1, half: 'left' }, { page: 2 }]);
    expect(displayItems(3, sizes, false, true)).toEqual([{ page: 0 }, { page: 1 }, { page: 2 }]);
  });

  it('@req RDR-21 stitching groups every N pages and ignores split', () => {
    expect(displayItems(5, sizes, true, false, 2)).toEqual([{ page: 0, last: 1 }, { page: 2, last: 3 }, { page: 4 }]);
    expect(displayItems(6, new Map(), false, false, 3)).toEqual([{ page: 0, last: 2 }, { page: 3, last: 5 }]);
    expect(displayItems(3, new Map(), false, false, 1)).toEqual([{ page: 0 }, { page: 1 }, { page: 2 }]);
    const items = displayItems(5, new Map(), false, false, 2);
    expect([0, 1, 2, 3, 4].map((p) => itemOfPage(items, p))).toEqual([0, 0, 1, 1, 2]);
  });

  it('@req RDR-21 a stitch offset leaves the first pages on their own', () => {
    expect(displayItems(6, new Map(), false, false, 2, 1)).toEqual([{ page: 0 }, { page: 1, last: 2 }, { page: 3, last: 4 }, { page: 5 }]);
    expect(displayItems(7, new Map(), false, false, 3, 2)).toEqual([{ page: 0 }, { page: 1 }, { page: 2, last: 4 }, { page: 5, last: 6 }]);
    expect(displayItems(2, new Map(), false, false, 2, 5)).toEqual([{ page: 0 }, { page: 1 }]);
    expect(displayItems(4, new Map(), false, false, 0, 1)).toEqual([{ page: 0 }, { page: 1 }, { page: 2 }, { page: 3 }]); // no stitching
  });
  it('maps a page to its first item', () => {
    const items = displayItems(3, sizes, true, false);
    expect(itemOfPage(items, 2)).toBe(3);
    expect(itemOfPage(items, 1)).toBe(1);
    expect(itemOfPage(items, 9)).toBe(3);
  });
});

describe('@req RDR-05 zoom and pan', () => {
  it('pan is clamped to the page bounds', () => {
    expect(panLimits(1, 400, 800)).toEqual({ x: 0, y: 0 });
    expect(panLimits(2, 400, 800)).toEqual({ x: 200, y: 400 });
    expect(clampPan(500, 200)).toBe(200);
    expect(clampPan(-500, 200)).toBe(-200);
  });
  it('a page change happens only at the edge and past the overscroll', () => {
    expect(edgeSwipe(0, -100, 200)).toBeNull(); // mid-pan
    expect(edgeSwipe(-200, -30, 200)).toBeNull(); // at edge, not far enough
    expect(edgeSwipe(-200, -100, 200)).toBe('left');
    expect(edgeSwipe(200, 100, 200)).toBe('right');
    expect(edgeSwipe(0, 100, 0)).toBe('right'); // unzoomed: always at the edge
  });
  it('double-tap keeps the tapped point under the finger', () => {
    const z = zoomAt(300, 400, 400, 800, { scale: 1, x: 0, y: 0 }, 2);
    // point 300 is +100 from centre: after 2× it would be at +200, so shift by −100.
    expect(z.scale).toBe(2);
    expect(z.x).toBe(-100);
    expect(z.y).toBeCloseTo(0);
    expect(zoomAt(0, 0, 400, 800, { scale: 1, x: 0, y: 0 }, 2)).toEqual({ scale: 2, x: 200, y: 400 });
  });
});

describe('crop borders and halves', () => {
  it('fits only the cropped region', () => {
    const l = croppedLayout(1000, 2000, { left: 0.1, top: 0.05, right: 0.1, bottom: 0.05 }, 400, 900);
    // cropped 800 × 1800, contain in 400 × 900 → scale 0.5
    expect(l.frameW).toBeCloseTo(400);
    expect(l.frameH).toBeCloseTo(900);
    expect(l.image).toEqual({ width: 500, height: 1000, left: -50, top: -50 });
  });
  it('shows one half of a spread', () => {
    const l = croppedLayout(2000, 1000, NO_CROP, 500, 1000, 'right');
    expect(l.frameW).toBeCloseTo(500);
    expect(l.image.left).toBeCloseTo(-500);
    expect(croppedLayout(2000, 1000, NO_CROP, 500, 1000, 'left').image.left).toBeCloseTo(0);
  });
});

describe('overlays', () => {
  it('brightness dims below zero and lifts above', () => {
    expect(brightnessOverlay({ enabled: false, value: -50 })).toBeNull();
    expect(brightnessOverlay({ enabled: true, value: -50 })).toEqual({ color: '#000000', opacity: 0.5 });
    expect(brightnessOverlay({ enabled: true, value: 100 })).toEqual({ color: '#ffffff', opacity: 0.5, blend: 'screen' });
  });
  it('colour filter', () => {
    expect(colorFilterOverlay({ enabled: true, rgba: '#FF000080', blend: 'multiply' })).toEqual({ color: 'rgba(255,0,0,0.502)', blend: 'multiply' });
    expect(colorFilterOverlay({ enabled: true, rgba: '#FF000000', blend: 'default' })).toBeNull();
  });
  it('filters and auto background', () => {
    expect(pageFilters(true, true)).toEqual([{ grayscale: 1 }, { invert: 1 }]);
    expect(pageFilters(false, false)).toEqual([]);
    expect(autoBackground('#F8F8F8')).toBe('#fff');
    expect(autoBackground('#101010')).toBe('#000');
    expect(autoBackground(null)).toBe('#000');
  });
});

describe('volume keys and large pages', () => {
  it('maps keys', () => {
    expect(volumeAction('down', false)).toBe('next');
    expect(volumeAction('up', false)).toBe('prev');
    expect(volumeAction('down', true)).toBe('prev');
  });
  it('@req ARC-04 slices pages over the decode limit', () => {
    expect(needsSlicing(720, 20000)).toBe(true);
    expect(needsSlicing(1200, 1800)).toBe(false);
  });
});
