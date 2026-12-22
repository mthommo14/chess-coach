import { useColorScheme } from 'react-native';

import { useAppearance } from './appearance';
import type { Scheme } from './palette';

/** Light or dark: what the player picked, or the system's until they do. */
export function useScheme(): Scheme {
  const system = useColorScheme();
  const { theme } = useAppearance();
  return theme ?? (system === 'dark' ? 'dark' : 'light');
}
