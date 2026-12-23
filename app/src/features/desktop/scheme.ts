import { useColorScheme } from 'react-native';

import { useAppearance } from './appearance';

export type Scheme = 'light' | 'dark';

/** Light or dark: what the player picked, or the computer's until they do. */
export function useScheme(): Scheme {
  const system = useColorScheme();
  const { theme } = useAppearance();
  return theme ?? (system === 'dark' ? 'dark' : 'light');
}
