import { createContext, use, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { darkColors, lightColors, type ThemeColors } from './tokens';

export interface Theme {
  readonly scheme: 'light' | 'dark';
  readonly colors: ThemeColors;
}

const LIGHT: Theme = { scheme: 'light', colors: lightColors };
const DARK: Theme = { scheme: 'dark', colors: darkColors };

/** Lets one part of the app, such as the desktop workspace, use its own palette. */
export const ThemeContext = createContext<Theme>(LIGHT);

/** Follows the system light or dark setting, or the one the player picked. */
export function ThemeProvider({ children, chosen }: { readonly children: ReactNode; readonly chosen?: 'light' | 'dark' | null }) {
  const system = useColorScheme();
  const scheme = chosen ?? system;
  return <ThemeContext value={scheme === 'dark' ? DARK : LIGHT}>{children}</ThemeContext>;
}

export function useTheme(): Theme {
  return use(ThemeContext);
}
