// The workspace's colours (docs/desktop-ux.md): a grey surround, white or charcoal panels, one blue for the next thing
// to do, and the board's own colours, which the player chooses.
import type { Grade } from './reviewModel';

export type Scheme = 'light' | 'dark';

export interface BoardColours {
  readonly light: string;
  readonly dark: string;
}

/** What the board starts with. */
export const BOARD: BoardColours = { light: '#EBE7DA', dark: '#778698' };

/** Each value is also a CSS variable of the same name. */
interface Tokens {
  /** Around the board. */
  readonly ground: string;
  readonly panel: string;
  /** The text box, a field and a menu. */
  readonly surface: string;
  readonly ink: string;
  readonly second: string;
  readonly muted: string;
  readonly line: string;
  readonly edge: string;
  readonly wash: string;
  readonly blue: string;
  /** The one main button. */
  readonly accent: string;
  /** The row or choice that is on. */
  readonly tint: string;
  readonly bad: string;
  readonly warn: string;
  readonly good: string;
}

export const TOKENS: Record<Scheme, Tokens> = {
  light: {
    ground: '#F4F5F7',
    panel: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#1B1E24',
    second: '#464D58',
    muted: '#666E7A',
    line: '#DFE2E7',
    edge: '#CCD0D6',
    wash: '#EEF1F5',
    blue: '#245BC5',
    accent: '#265ECB',
    tint: '#E9F0FF',
    bad: '#BC3044',
    warn: '#935E00',
    good: '#16724E',
  },
  dark: {
    ground: '#111316',
    panel: '#17191D',
    surface: '#202329',
    ink: '#F2F3F5',
    second: '#C9CDD3',
    muted: '#A0A6B0',
    line: '#30343A',
    edge: '#444A54',
    wash: '#242830',
    blue: '#88B3FF',
    accent: '#3268D4',
    tint: '#22334F',
    bad: '#FF8189',
    warn: '#F3CB56',
    good: '#67CFA3',
  },
};

type Tone = 'plain' | 'bad' | 'warn';

/** The squares of the last move, on a light square and on a dark one. They hold on every board. */
export const MOVE_TINTS: Record<Tone, BoardColours> = {
  plain: { light: '#B5D2F3', dark: '#81ACE0' },
  warn: { light: '#F3DD9F', dark: '#D6B468' },
  bad: { light: '#EFB0A9', dark: '#CC7D7D' },
};

const TONE: Partial<Record<Grade, Tone>> = { inaccuracy: 'warn', mistake: 'bad', blunder: 'bad', missed_mate: 'bad', allowed_mate: 'bad' };

/** How the squares of a move are coloured: by its grade when it cost something. */
export const moveTint = (grade: Grade | null | undefined): BoardColours => MOVE_TINTS[(grade && TONE[grade]) || 'plain'];

/** The palette as CSS custom properties. */
export function cssVariables(scheme: Scheme, board: BoardColours): Record<`--${string}`, string> {
  return Object.fromEntries(
    Object.entries({
      ...TOKENS[scheme],
      'sq-light': board.light,
      'sq-dark': board.dark,
      'on-light': coordinateOn(board.light, board.dark),
      'on-dark': coordinateOn(board.dark, board.light),
    }).map(([name, value]) => [`--${name}`, value]),
  );
}

// ---------- the colours to choose from ----------

const SHADES = ['pale', 'light', 'medium', 'deep', 'dark'] as const;
const HUES: Readonly<Record<string, readonly [string, string, string, string, string]>> = {
  clay: ['#F8DECE', '#D7AB99', '#AD745E', '#915445', '#713831'],
  sand: ['#F5E7D6', '#D4B589', '#A07E66', '#835A3A', '#62412D'],
  straw: ['#EBE7DA', '#CEC2A0', '#AA9667', '#826E4A', '#635837'],
  olive: ['#EDF0D5', '#BBC48E', '#919B63', '#747E49', '#4D5934'],
  sage: ['#E4EFDF', '#9DC3AD', '#658F84', '#477768', '#2F574B'],
  teal: ['#D5EBED', '#94BEC4', '#588995', '#35677B', '#2B4B56'],
  slate: ['#DFEBF8', '#A4BAD3', '#778698', '#506887', '#324B69'],
  violet: ['#EEE6F5', '#B9A6CA', '#8E7CA7', '#715D8E', '#4A3A61'],
  rose: ['#F7DFE9', '#D6A4B9', '#AE768E', '#92566F', '#6B364F'],
  grey: ['#E5E8EA', '#B7BCC2', '#7E8490', '#555F70', '#373C46'],
};

export interface Swatch {
  readonly colour: string;
  /** "Deep teal": said to a screen reader, and shown on a rest of the pointer. */
  readonly name: string;
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Ten across, five down, from pale to dark. */
export const SWATCHES: readonly Swatch[] = SHADES.flatMap((shade, row) => Object.entries(HUES).map(([hue, colours]) => ({ colour: colours[row]!, name: upper(`${shade} ${hue}`) })));

export const swatchName = (colour: string) => SWATCHES.find((one) => one.colour === colour)?.name ?? 'Own colour';

// ---------- contrast ----------

const HEX = /^#[0-9a-f]{6}$/i;

/** A stored colour as `#RRGGBB`; null for anything else. */
export const parseHex = (text: string): string | null => (HEX.test(text) ? text.toUpperCase() : null);

const channels = (hex: string) => [16, 8, 0].map((shift) => (parseInt(hex.slice(1), 16) >> shift) & 255);

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Two square colours closer than this are hard to tell apart. */
export const MIN_SQUARE_CONTRAST = 1.6;

const darker = (hex: string) => `#${channels(hex).map((value) => Math.round(value * 0.7).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
/** Letters this small have to stand out at least this much; white is as good as it gets on a mid grey. */
const READABLE = 4.5;
const WHITE_IS_ENOUGH = 3;

/** The letters and numbers on a square: a deeper shade of the other squares, or whichever of white and black reads. */
export function coordinateOn(square: string, other: string): string {
  if (contrast(darker(other), square) >= READABLE) return darker(other);
  return contrast('#FFFFFF', square) >= WHITE_IS_ENOUGH ? '#FFFFFF' : '#15181D';
}
