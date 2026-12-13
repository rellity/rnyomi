import { createContext, useContext, type ReactNode } from 'react';

import { palettes, type Theme } from './tokens';

const fallback: Theme = { name: 'light', dark: false, colors: palettes.light };
const ThemeContext = createContext<Theme>(fallback);

export function ThemeProvider({ theme, children }: { theme: Theme; children: ReactNode }) {
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
