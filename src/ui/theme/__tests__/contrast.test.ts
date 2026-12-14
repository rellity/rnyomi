import { palettes, type ColorTokens, type ThemeName } from '../tokens';

/** WCAG 2.1 relative luminance of a #RRGGBB colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

type Key = keyof ColorTokens;
const surfaces: Key[] = ['background', 'surface', 'surfaceRaised'];
/** Foregrounds used as body text (AA 4.5:1) on every surface. */
const textOn: Key[] = ['text', 'textMuted', 'primary', 'danger', 'tabInactive'];
/** Foregrounds used for icons, badges and large text (AA non-text 3:1). */
const iconOn: Key[] = ['accent'];

describe('@req NFR-14 colour contrast (WCAG 2.1 AA)', () => {
  it('contrast() matches known reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  for (const name of Object.keys(palettes) as ThemeName[]) {
    const c = palettes[name];
    it(`${name}: text 4.5:1, icons 3:1, filled buttons 4.5:1`, () => {
      const fails: string[] = [];
      for (const bg of surfaces) {
        for (const fg of textOn) if (contrast(c[fg], c[bg]) < 4.5) fails.push(`${fg}/${bg} ${contrast(c[fg], c[bg]).toFixed(2)}`);
        for (const fg of iconOn) if (contrast(c[fg], c[bg]) < 3) fails.push(`${fg}/${bg} ${contrast(c[fg], c[bg]).toFixed(2)}`);
      }
      if (contrast(c.onPrimary, c.primary) < 4.5) fails.push('onPrimary/primary');
      if (contrast(c.onDanger, c.danger) < 4.5) fails.push('onDanger/danger');
      expect(fails).toEqual([]);
    });
  }
});
