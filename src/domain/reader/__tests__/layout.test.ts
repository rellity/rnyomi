import { tapAction, tapGrid, tileRects } from '../layout';

describe('@req PLG-24 tile descrambling geometry', () => {
  it('maps output positions to scrambled tiles row-major', () => {
    const r = tileRects(200, 100, 2, 2, [3, 2, 1, 0]);
    expect(r[0]).toEqual({ dx: 0, dy: 0, w: 100, h: 50, sx: 100, sy: 50 });
    expect(r[1]).toMatchObject({ dx: 100, dy: 0, sx: 0, sy: 50 });
    expect(r[3]).toMatchObject({ dx: 100, dy: 50, sx: 0, sy: 0 });
  });
  it('invalid orders fall back to identity', () => {
    expect(tileRects(10, 10, 2, 1, [0, 0]).map((t) => t.sx)).toEqual([0, 5]);
    expect(tileRects(10, 10, 2, 1, [0]).map((t) => t.sx)).toEqual([0, 5]);
  });
});

describe('tap zones', () => {
  it('default layout; RTL swaps left and right', () => {
    expect(tapAction('default', 'none', 'paged_ltr', 10, 50, 300, 600)).toBe('prev');
    expect(tapAction('default', 'none', 'paged_ltr', 290, 50, 300, 600)).toBe('next');
    expect(tapAction('default', 'none', 'paged_ltr', 150, 300, 300, 600)).toBe('menu');
    expect(tapAction('default', 'none', 'paged_rtl', 10, 50, 300, 600)).toBe('next');
  });
  it('inversion and other presets', () => {
    expect(tapAction('default', 'horizontal', 'paged_ltr', 10, 50, 300, 600)).toBe('next');
    expect(tapAction('l_shaped', 'vertical', 'paged_ltr', 150, 10, 300, 600)).toBe('next');
    expect(tapAction('kindle', 'none', 'webtoon', 150, 10, 300, 600)).toBe('menu');
    expect(tapGrid('disabled', 'none', 'paged_ltr').flat().every((a) => a === 'menu')).toBe(true);
  });
});
