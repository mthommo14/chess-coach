import { useSyncExternalStore } from 'react';

import { useAppearance } from './appearance';

export type Scheme = 'light' | 'dark';

const darkness = () => window.matchMedia('(prefers-color-scheme: dark)');

function subscribe(listener: () => void) {
  const dark = darkness();
  dark.addEventListener('change', listener);
  return () => dark.removeEventListener('change', listener);
}

/** Light or dark: what the player picked, or the computer's until they do. */
export function useScheme(): Scheme {
  const system = useSyncExternalStore(subscribe, () => darkness().matches, () => false);
  const { theme } = useAppearance();
  return theme ?? (system ? 'dark' : 'light');
}
