import { Platform, type TextStyle } from 'react-native';

// T3 Code's mobile type scale (global.css @theme and src/lib/typography.ts).
export const TYPE = {
  micro: { fontSize: 11, lineHeight: 14 },
  caption: { fontSize: 12, lineHeight: 16 },
  label: { fontSize: 13, lineHeight: 17 },
  footnote: { fontSize: 14, lineHeight: 19 },
  body: { fontSize: 16, lineHeight: 23 },
  headline: { fontSize: 18, lineHeight: 23 },
  title: { fontSize: 21, lineHeight: 28 },
  largeTitle: { fontSize: 26, lineHeight: 32 },
  display: { fontSize: 30, lineHeight: 36 },
} as const satisfies Record<string, TextStyle>;

export type TextRole = keyof typeof TYPE;

// T3 uses the system font on iOS by default; the web gets the platform's system stack, except on
// the desktop screens, which set --cc-font to the font they bring with them.
export const FONT_FAMILY = Platform.select({
  web: 'var(--cc-font, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif)',
  default: undefined,
});

export const MONO_FAMILY = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
});

export const WEIGHT = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const satisfies Record<string, TextStyle['fontWeight']>;

/** T3's Tailwind rem is 14px, so one spacing unit is 3.5px. `space(3.5)` is T3's `p-3.5`. */
export function space(units: number): number {
  return units * 3.5;
}
