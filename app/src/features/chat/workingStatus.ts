import { formatElapsed } from '@/lib/time';

// The floating status above the composer (T3's floating-working-status.ts, narrowed to
// what Chess Coach needs).
export type WorkingStatus =
  | { readonly kind: 'working'; readonly startedAt: string }
  | { readonly kind: 'stopping' }
  | { readonly kind: 'connection'; readonly label: string; readonly onPress: () => void };

export function workingLabel(startedAt: string, now: number): string {
  return `Working for ${formatElapsed(Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000)))}`;
}
