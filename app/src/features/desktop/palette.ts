// The desktop colours: a blue surround, a dock, and ivory and ebony for the pieces and the main action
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
  { id: 'harbour', name: 'Harbour', light: '#F2E8D3', dark: '#6B879C' },
  { id: 'clay', name: 'Clay', light: '#F9E2CD', dark: '#AD745E' },
  { id: 'heather', name: 'Heather', light: '#EEE6F5', dark: '#8E7CA7' },
  { id: 'forest', name: 'Forest', light: '#E4EFDF', dark: '#658F84' },
  { id: 'coffee', name: 'Coffee', light: '#F5E7D6', dark: '#A07E66' },
  { id: 'graphite', name: 'Graphite', light: '#E5E8EA', dark: '#7E8490' },
];
export const HARBOUR = PRESETS[0]!;

/** Each value is also a CSS variable of the same name, which `desktop.css` reads. */
interface Tokens {
  /** Around the board and under the rail. */
  readonly wall: string;
  /** The dock and full-width tables. */
  readonly panel: string;
  readonly ink: string;
  readonly muted: string;
  /** Links, focus and the selected label. */
  readonly action: string;
  /** The main button and what is written on it. */
  readonly main: string;
  readonly inverse: string;
  /** Behind the coach's words. */
  readonly note: string;
  /** A quiet control. */
  readonly wash: string;
  /** The current move or choice. */
  readonly current: string;
  /** The edge of a control. */
  readonly field: string;
  /** A divider nobody needs to see. */
  readonly line: string;
  /** The symbol on a grade's disc. */
  readonly on: string;
  readonly brilliant: string;
  readonly best: string;
  readonly excellent: string;
  readonly good: string;
  readonly book: string;
  readonly inaccuracy: string;
  readonly mistake: string;
  readonly blunder: string;
  /** Behind a message about something that went well, wrong or needs care. */
  readonly 'good-wash': string;
  readonly 'bad-wash': string;
  readonly 'warn-wash': string;
  readonly backdrop: string;
}

const IVORY = '#FFFCF1';
const EBONY = '#101D2A';

const DARK: Tokens = {
  wall: '#173A55',
  panel: '#112B40',
  ink: '#F3F7FA',
  muted: '#B9CAD8',
  action: '#A7D5FF',
  main: IVORY,
  inverse: EBONY,
  note: '#244964',
  wash: '#203F58',
  current: '#28445D',
  field: '#819DB4',
  line: '#38566D',
  on: '#102739',
  brilliant: '#68DAF0',
  best: '#81D9A3',
  excellent: '#8CCFBD',
  good: '#BCCFCC',
  book: '#CDBDF6',
  inaccuracy: '#F3D474',
  mistake: '#FFAC8C',
  blunder: '#FF99B1',
  'good-wash': '#254A52',
  'bad-wash': '#3C3F54',
  'warn-wash': '#3A4949',
  backdrop: '#08131EB3',
};

const LIGHT: Tokens = {
  wall: '#CCDEEA',
  panel: '#F8FBFD',
  ink: '#102739',
  muted: '#375368',
  action: '#185587',
  main: EBONY,
  inverse: IVORY,
  note: '#C4DCEA',
  wash: '#E1EDF6',
  current: '#D6E2EB',
  field: '#607A8F',
  line: '#C2D6E3',
  on: '#FFFFFF',
  brilliant: '#00657A',
  best: '#146543',
  excellent: '#24675B',
  good: '#425D61',
  book: '#5E537C',
  inaccuracy: '#795800',
  mistake: '#9D3715',
  blunder: '#A72246',
  'good-wash': '#DDE9E7',
  'bad-wash': '#F0E5EB',
  'warn-wash': '#EBEBE4',
  backdrop: '#10273980',
};

const TOKENS: Record<Scheme, Tokens> = { light: LIGHT, dark: DARK };

/** Drawn on the board, whose squares are the same in both themes. */
const ON_BOARD = {
  ivory: IVORY,
  ebony: EBONY,
  /** The tint of a move with no grade. */
  hint: '#75C0FF',
  selected: '#B7DAFA',
  arrow: '#104E79',
  'arrow-good': '#146543',
  'arrow-bad': '#A72246',
} as const;

/** A grade's colour on the squares of a move. The dark theme's in both: the light theme's are deep enough to hide a black piece. */
export function boardTint(grade: Grade): string {
  return DARK[grade === 'missed_mate' || grade === 'allowed_mate' ? 'blunder' : grade];
}

export function desktopColors(scheme: Scheme, board: BoardColours): ThemeColors {
  const c = TOKENS[scheme];
  return {
    screen: c.wall,
    card: c.panel,
    header: c.panel,
    input: c.panel,
    glassSurface: c.panel,
    glassFallback: c.panel,
    segmentSelected: c.panel,
    cardAlt: c.wash,
    groupedCard: c.wash,
    subtle: c.wash,
    secondary: c.wash,
    userBubble: c.wash,
    composerSurface: c.panel,
    mdCodeBg: c.wash,
    mdBlockquoteBg: c.wash,
    segmentTrack: c.wash,
    foreground: c.ink,
    secondaryForeground: c.ink,
    prominentAction: c.main,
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
    primary: c.main,
    primaryForeground: c.inverse,
    primaryText: c.action,
    focus: c.action,
    mdLink: c.action,
    warningForeground: c.inaccuracy,
    warningBorder: c.inaccuracy,
    prominentActionForeground: c.inverse,
    subtleStrong: c.current,
    warning: c['warn-wash'],
    success: c['good-wash'],
    successForeground: c.best,
    danger: c['bad-wash'],
    dangerForeground: c.blunder,
    dangerBorder: c.blunder,
    backdrop: c.backdrop,
    shadow: '#08131E',
    composerShadowOpacity: 0,
    boardLight: board.light,
    boardDark: board.dark,
    boardCoordOnLight: inkOn(board.light),
    boardCoordOnDark: inkOn(board.dark),
    boardLastMove: `${ON_BOARD.hint}8A`,
    boardSelected: ON_BOARD.selected,
    boardMoveDot: EBONY,
    boardCheck: '#B5283DBF',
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
  return contrast('#08131E', square) >= contrast('#FFFFFF', square) ? '#08131E' : '#FFFFFF';
}

/** Below this the two square colours are hard to tell apart. */
export const MIN_SQUARE_CONTRAST = 3;
