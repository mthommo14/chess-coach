// The desktop colours: slate surfaces, parchment squares and a copper accent (docs/desktop-ux.md).
// They fill the same ThemeColors the phone uses, so shared parts such as the chat restyle themselves.
import type { ThemeColors } from '@/theme/tokens';

export type Scheme = 'light' | 'dark';

export interface BoardColours {
  readonly light: string;
  readonly dark: string;
}

export interface Preset extends BoardColours {
  readonly id: string;
  readonly name: string;
}

export const PRESETS: readonly Preset[] = [
  { id: 'harbour', name: 'Harbour', light: '#F2E8D3', dark: '#6B879C' },
  { id: 'clay', name: 'Clay', light: '#F9E2CD', dark: '#AD745E' },
  { id: 'heather', name: 'Heather', light: '#EEE6F5', dark: '#8E7CA7' },
  { id: 'forest', name: 'Forest', light: '#E4EFDF', dark: '#658F84' },
  { id: 'coffee', name: 'Coffee', light: '#F5E7D6', dark: '#A07E66' },
  { id: 'graphite', name: 'Graphite', light: '#E5E8EA', dark: '#7E8490' },
];
export const HARBOUR = PRESETS[0]!;

interface Base {
  readonly screen: string;
  readonly card: string;
  readonly alt: string;
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  readonly field: string;
  readonly accent: string;
  readonly onAccent: string;
  readonly wash: string;
  readonly good: string;
  readonly goodWash: string;
  readonly bad: string;
  readonly badWash: string;
  readonly backdrop: string;
  readonly shadow: string;
  readonly shadowOpacity: number;
}

const LIGHT: Base = {
  screen: '#F2F3F5',
  card: '#FFFFFF',
  alt: '#EDF0F4',
  ink: '#1C2530',
  muted: '#515E70',
  line: '#D8DDE4',
  field: '#768293',
  accent: '#914309',
  onAccent: '#FFFFFF',
  wash: '#FCEBD8',
  good: '#00665C',
  goodWash: '#D8F4EC',
  bad: '#A22F38',
  badWash: '#FFEAEC',
  backdrop: '#00000052',
  shadow: '#182432',
  shadowOpacity: 0.09,
};

const DARK: Base = {
  screen: '#14171C',
  card: '#1D2128',
  alt: '#252A33',
  ink: '#F2F4F7',
  muted: '#ABB5C3',
  line: '#363D48',
  field: '#818D9E',
  accent: '#FFBF69',
  onAccent: '#291B09',
  wash: '#403428',
  good: '#81DFCB',
  goodWash: '#163937',
  bad: '#FFA5A0',
  badWash: '#48272E',
  backdrop: '#00000085',
  shadow: '#000000',
  shadowOpacity: 0.33,
};

const BASE: Record<Scheme, Base> = { light: LIGHT, dark: DARK };

export function desktopColors(scheme: Scheme, board: BoardColours): ThemeColors {
  const c = BASE[scheme];
  return {
    screen: c.screen,
    card: c.card,
    header: c.card,
    input: c.card,
    glassSurface: c.card,
    glassFallback: c.card,
    segmentSelected: c.card,
    cardAlt: c.alt,
    groupedCard: c.alt,
    subtle: c.alt,
    secondary: c.alt,
    userBubble: c.alt,
    composerSurface: c.alt,
    mdCodeBg: c.alt,
    mdBlockquoteBg: c.alt,
    segmentTrack: c.alt,
    foreground: c.ink,
    secondaryForeground: c.ink,
    prominentAction: c.ink,
    icon: c.ink,
    headerForeground: c.ink,
    mdBody: c.ink,
    mdStrong: c.ink,
    mdCodeText: c.ink,
    userBubbleForeground: c.ink,
    foregroundSecondary: c.muted,
    foregroundMuted: c.muted,
    placeholder: c.muted,
    iconMuted: c.muted,
    iconSubtle: c.muted,
    mdInlineCodeText: c.muted,
    userBubbleForegroundMuted: c.muted,
    border: c.line,
    borderSubtle: c.line,
    separator: c.line,
    headerBorder: c.line,
    mdHr: c.line,
    inputBorder: c.field,
    composerBorder: c.field,
    mdBlockquoteBorder: c.field,
    primary: c.accent,
    primaryText: c.accent,
    focus: c.accent,
    mdLink: c.accent,
    warningForeground: c.accent,
    warningBorder: c.accent,
    primaryForeground: c.onAccent,
    prominentActionForeground: scheme === 'light' ? '#FFFFFF' : c.screen,
    subtleStrong: c.wash,
    warning: c.wash,
    success: c.goodWash,
    successForeground: c.good,
    danger: c.badWash,
    dangerForeground: c.bad,
    dangerBorder: c.bad,
    backdrop: c.backdrop,
    shadow: c.shadow,
    composerShadowOpacity: c.shadowOpacity,
    boardLight: board.light,
    boardDark: board.dark,
    boardCoordOnLight: inkOn(board.light),
    boardCoordOnDark: inkOn(board.dark),
    boardLastMove: '#FFCC498F',
    boardSelected: '#FFCB67',
    boardMoveDot: '#17232E',
    boardCheck: '#B5283DBF',
    boardHint: '#9C3C09',
    boardArrowNeutral: '#9C3C09',
    boardArrowGood: '#005A54',
    boardArrowBad: '#99213D',
    boardHighlight: '#F5A32480',
  };
}

/** The palette as CSS custom properties, which `desktop.css` reads. */
export function cssVariables(scheme: Scheme, board: BoardColours): Record<`--${string}`, string> {
  const c = BASE[scheme];
  return {
    '--bg': c.screen,
    '--card': c.card,
    '--alt': c.alt,
    '--ink': c.ink,
    '--muted': c.muted,
    '--line': c.line,
    '--field': c.field,
    '--accent': c.accent,
    '--on': c.onAccent,
    '--wash': c.wash,
    '--ok': c.good,
    '--okbg': c.goodWash,
    '--bad': c.bad,
    '--badbg': c.badWash,
    '--backdrop': c.backdrop,
    '--bubble': scheme === 'light' ? c.alt : '#F5F6F8',
    '--bubble-ink': LIGHT.ink,
    '--shade': scheme === 'light' ? '#18243217' : '#00000055',
    '--sq-light': board.light,
    '--sq-dark': board.dark,
    '--ink-on-light': inkOn(board.light),
    '--ink-on-dark': inkOn(board.dark),
  };
}

// ---------- contrast ----------

const HEX = /^#[0-9a-f]{6}$/i;

/** Six hex digits, with or without the hash, as `#RRGGBB`; null for anything else. */
export function parseHex(text: string): string | null {
  const value = text.trim().startsWith('#') ? text.trim() : `#${text.trim()}`;
  return HEX.test(value) ? value.toUpperCase() : null;
}

export function luminance(hex: string): number {
  const value = parseInt(hex.slice(1, 7), 16);
  const [r, g, b] = [16, 8, 0].map((shift) => {
    const channel = ((value >> shift) & 255) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The near-black or white that reads better on a square. */
export function inkOn(square: string): string {
  return contrast('#101820', square) >= contrast('#FFFFFF', square) ? '#101820' : '#FFFFFF';
}

/** Below this the two square colours are hard to tell apart. */
export const MIN_SQUARE_CONTRAST = 3;
