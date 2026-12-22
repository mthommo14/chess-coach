// The desktop colours: near-black and near-white grounds, one blue for what matters and quiet greys for the rest
// (docs/desktop-ux.md). They fill the same ThemeColors the phone uses, so shared parts such as the chat follow.
import type { ThemeColors } from '@/theme/tokens';

import type { Grade } from './reviewModel';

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
  { id: 'harbour', name: 'Harbour', light: '#EBE7DA', dark: '#778698' },
  { id: 'clay', name: 'Clay', light: '#F9E2CD', dark: '#AD745E' },
  { id: 'heather', name: 'Heather', light: '#EEE6F5', dark: '#8E7CA7' },
  { id: 'forest', name: 'Forest', light: '#E4EFDF', dark: '#658F84' },
  { id: 'coffee', name: 'Coffee', light: '#F5E7D6', dark: '#A07E66' },
  { id: 'graphite', name: 'Graphite', light: '#E5E8EA', dark: '#7E8490' },
];
export const HARBOUR = PRESETS[0]!;

/** Each value is also a CSS variable of the same name, which `desktop.css` reads. */
interface Tokens {
  /** Around the board and behind a page. */
  readonly ground: string;
  /** The rail and the dock. */
  readonly side: string;
  /** What is lifted off either: a field, a menu, a message box. */
  readonly surface: string;
  readonly ink: string;
  /** Running text and the labels of controls. */
  readonly second: string;
  readonly muted: string;
  /** Lines, fills and edges are this at a low opacity. */
  readonly rgb: string;
  /** The one main button. */
  readonly accent: string;
  /** Focus, the current place and anything else to notice. */
  readonly blue: string;
  /** The edge of a text field. */
  readonly field: string;
  readonly brilliant: string;
  readonly good: string;
  readonly book: string;
  readonly warn: string;
  readonly hot: string;
  readonly bad: string;
}

export const TOKENS: Record<Scheme, Tokens> = {
  light: {
    ground: '#FDFDFD',
    side: '#F7F7F7',
    surface: '#FFFFFF',
    ink: '#202020',
    second: '#535353',
    muted: '#696969',
    rgb: '0 0 0',
    accent: '#265ECB',
    blue: '#245BC5',
    field: '#888888',
    brilliant: '#137288',
    good: '#16724E',
    book: '#695491',
    warn: '#945601',
    hot: '#A54C1A',
    bad: '#BC3044',
  },
  dark: {
    ground: '#080808',
    side: '#0E0E0E',
    surface: '#181818',
    ink: '#F2F2F2',
    second: '#C6C6C6',
    muted: '#9B9B9B',
    rgb: '255 255 255',
    accent: '#3268D4',
    blue: '#88B3FF',
    field: '#888888',
    brilliant: '#68D6EF',
    good: '#67CFA3',
    book: '#BAA4E2',
    warn: '#ECB65F',
    hot: '#FFA474',
    bad: '#FF8189',
  },
};

/** The near-black that reads on every light square. */
const INK = '#151515';

/** Drawn on the board, whose squares are the same in both themes. */
const ON_BOARD = {
  arrow: '#224C90',
  'arrow-good': '#16724E',
  'arrow-bad': '#BC3044',
} as const;

/** The tint on the squares of a move: its grade's, or this when it has none. */
const PLAIN_MOVE = '#81BAFF';
const MOVE_TINTS: Record<Grade, string> = {
  brilliant: '#6DD4E1',
  best: '#87D5A7',
  excellent: '#87D5A7',
  good: '#B3C7CD',
  book: '#CCB5EF',
  inaccuracy: '#FFBE56',
  mistake: '#FF9B52',
  blunder: '#FA8386',
  missed_mate: '#FA8386',
  allowed_mate: '#FA8386',
};

export function boardTint(grade: Grade | null | undefined): string {
  return grade ? MOVE_TINTS[grade] : PLAIN_MOVE;
}

export function desktopColors(scheme: Scheme, board: BoardColours): ThemeColors {
  const c = TOKENS[scheme];
  // React Native for web drops the newer `rgb(r g b / a)`.
  const tint = (opacity: number) => `rgba(${c.rgb.split(' ').join(', ')}, ${opacity})`;
  return {
    screen: c.side,
    card: c.surface,
    header: c.side,
    input: c.surface,
    glassSurface: c.surface,
    glassFallback: c.surface,
    segmentSelected: c.surface,
    composerSurface: c.surface,
    cardAlt: c.surface,
    groupedCard: tint(0.05),
    subtle: tint(0.05),
    secondary: tint(0.05),
    segmentTrack: tint(0.05),
    mdCodeBg: tint(0.05),
    mdBlockquoteBg: 'transparent',
    subtleStrong: tint(0.09),
    userBubble: tint(0.085),
    foreground: c.ink,
    secondaryForeground: c.ink,
    headerForeground: c.ink,
    mdStrong: c.ink,
    mdCodeText: c.ink,
    userBubbleForeground: c.ink,
    icon: c.second,
    mdBody: c.second,
    mdInlineCodeText: c.second,
    foregroundSecondary: c.muted,
    foregroundMuted: c.muted,
    placeholder: c.muted,
    iconMuted: c.muted,
    iconSubtle: c.muted,
    userBubbleForegroundMuted: c.muted,
    border: tint(0.1),
    borderSubtle: tint(0.1),
    separator: tint(0.1),
    headerBorder: tint(0.1),
    mdHr: tint(0.1),
    inputBorder: tint(0.16),
    composerBorder: tint(0.16),
    mdBlockquoteBorder: tint(0.16),
    primary: c.accent,
    prominentAction: c.accent,
    primaryForeground: '#FFFFFF',
    prominentActionForeground: '#FFFFFF',
    primaryText: c.blue,
    focus: c.blue,
    mdLink: c.blue,
    warning: tint(0.05),
    warningForeground: c.warn,
    warningBorder: c.warn,
    success: tint(0.05),
    successForeground: c.good,
    danger: tint(0.05),
    dangerForeground: c.bad,
    dangerBorder: c.bad,
    backdrop: '#00000066',
    shadow: '#000000',
    composerShadowOpacity: 0,
    boardLight: board.light,
    boardDark: board.dark,
    boardCoordOnLight: inkOn(board.light),
    boardCoordOnDark: inkOn(board.dark),
    boardLastMove: `${PLAIN_MOVE}8F`,
    boardSelected: '#A7CAFA',
    boardMoveDot: INK,
    boardCheck: '#BC3044BF',
    boardHint: ON_BOARD.arrow,
    boardArrowNeutral: ON_BOARD.arrow,
    boardArrowGood: ON_BOARD['arrow-good'],
    boardArrowBad: ON_BOARD['arrow-bad'],
    boardHighlight: `${ON_BOARD.arrow}66`,
  };
}

/** The palette as CSS custom properties. */
export function cssVariables(scheme: Scheme, board: BoardColours): Record<`--${string}`, string> {
  return Object.fromEntries(
    Object.entries({
      ...TOKENS[scheme],
      ...ON_BOARD,
      'sq-light': board.light,
      'sq-dark': board.dark,
      'ink-on-light': inkOn(board.light),
      'ink-on-dark': inkOn(board.dark),
    }).map(([name, value]) => [`--${name}`, value]),
  );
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
  return contrast(INK, square) >= contrast('#FFFFFF', square) ? INK : '#FFFFFF';
}

/** Below this the two square colours are hard to tell apart. */
export const MIN_SQUARE_CONTRAST = 3;
