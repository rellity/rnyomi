/** rnyomi design tokens. Original palette: ink-violet primary, warm amber accent. */

export interface ColorTokens {
  background: string;
  surface: string;
  surfaceRaised: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  border: string;
  danger: string;
  onDanger: string;
  tabInactive: string;
}

export type ThemeName = 'light' | 'dark' | 'black';

export const palettes: Record<ThemeName, ColorTokens> = {
  light: {
    background: '#F7F6FB',
    surface: '#FFFFFF',
    surfaceRaised: '#EEEBF7',
    text: '#1A1726',
    textMuted: '#5E5A70',
    primary: '#5A48C8',
    onPrimary: '#FFFFFF',
    accent: '#B86A00',
    border: '#DAD6E6',
    danger: '#B3261E',
    onDanger: '#FFFFFF',
    tabInactive: '#646078',
  },
  dark: {
    background: '#14121C',
    surface: '#1D1A28',
    surfaceRaised: '#272336',
    text: '#ECE9F6',
    textMuted: '#A9A4BC',
    primary: '#B4A8FF',
    onPrimary: '#21184F',
    accent: '#FFB95C',
    border: '#3A3550',
    danger: '#F2B8B5',
    onDanger: '#601410',
    tabInactive: '#8F8AA3',
  },
  black: {
    background: '#000000',
    surface: '#0B0A10',
    surfaceRaised: '#17151F',
    text: '#ECE9F6',
    textMuted: '#A9A4BC',
    primary: '#B4A8FF',
    onPrimary: '#21184F',
    accent: '#FFB95C',
    border: '#2A2638',
    danger: '#F2B8B5',
    onDanger: '#601410',
    tabInactive: '#8F8AA3',
  },
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16, pill: 999 } as const;
export const typography = {
  title: { fontSize: 22, fontWeight: '700' },
  heading: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 15, fontWeight: '400' },
  caption: { fontSize: 13, fontWeight: '400' },
} as const;
/** Minimum touch target (NFR-14). */
export const minTouch = 48;

export interface Theme {
  name: ThemeName;
  dark: boolean;
  colors: ColorTokens;
}

export function resolveTheme(
  preference: 'system' | 'light' | 'dark',
  systemScheme: 'light' | 'dark' | null | undefined,
  pureBlack: boolean,
): Theme {
  const dark = preference === 'dark' || (preference === 'system' && systemScheme === 'dark');
  const name: ThemeName = dark ? (pureBlack ? 'black' : 'dark') : 'light';
  return { name, dark, colors: palettes[name] };
}
