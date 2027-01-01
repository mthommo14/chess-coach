// What the pill has room for. Everything in it has a width that is known before it is drawn, so what does not fit is left out
// in one order, and nothing is cut off or pressed together. Pure: how wide a text is comes from outside.
import type { Control } from '../board/controlTable';
import { fieldWords } from './places';
import type { Saying } from './sayings';

/** What can be left out, by what makes room: `pill.css` does each of them. */
export type Give =
  /** The pencil for a finger, the steps to both ends, and turning the board. */
  | 'pencil' | 'far' | 'turn'
  /** The words of the buttons that have a sign, and the sign and the key on the light one. */
  | 'words' | 'key'
  /** The way to the text box, the long name of a way back, from a page, from what lies on the board or from a move, and the long words of the menu's field. */
  | 'ask' | 'home' | 'finds'
  /** A sentence that can be said in fewer words. */
  | 'short'
  /** The buttons of the board, for something that goes away again. The round one stays, because Space presses it. */
  | 'middle' | 'others'
  /** The words stand in two small lines. */
  | 'lines';

type Given = ReadonlySet<Give>;

/** Everything that stands in the pill, from the left to the right. */
export interface Bar {
  readonly left: readonly Control[];
  readonly right: readonly Control[];
  readonly next: Control | null;
  readonly saying: Saying | null;
  /** The words of the menu's field, where there is nothing else to say. */
  readonly finds: string | null;
  /** In use it can always be put away. */
  readonly pencil: 'on' | 'off' | null;
  /** What takes back the last thing drawn, while something is. */
  readonly rubs: boolean;
  readonly turn: boolean;
  /** The way back from a page. */
  readonly home: string | null;
  readonly ask: boolean;
  /** There is a keyboard, and the buttons say which key does the same. */
  readonly keys: boolean;
}

/** What `home` is called where it is short, and what `finds` says there. */
export const SHORT_HOME = 'Board';
/** "Back to the game" on the light button. On a page it would say as little as "Board" beside it, and a phone has its own order. */
const SHORT_BACK = 'Back';
export function labelOf({ act, label, short = label }: Control, { home, keys }: Pick<Bar, 'home' | 'keys'>, given: Given): string {
  if (!given.has('home')) return label;
  return act === 'leave' && home === null && keys ? SHORT_BACK : short;
}
export const SHORT_FINDS = fieldWords(true);

/** `pill.css` has the same: the button of an icon, the room between two things, and at both ends. */
const ICON = 44;
const GAP = 2;
const ENDS = 8;
/** On the smallest phones. */
const TIGHT = 330;
const ICON_TIGHT = 38;
/** The padding of a button, and what a sign before its words takes with the lesser padding there. */
const TEXT = 32;
const TEXT_TIGHT = 24;
const SIGN = 22;
const SIGN_TIGHT = 26;
/** The padding of what is said. */
const SAID = 20;
/** The move between the steps. */
const MOVE = 96;
const MOVE_TIGHT = 76;
/** The padding of the menu's field, and the field when it is cut. */
const FOUND = 18;
const FINDS = 60;

type Measure = (text: string) => number;

/** How wide a part is with this left out. */
type Part = (given: Given) => number;

export function partsOf({ left, right, next, saying, finds, pencil, rubs, turn, home, ask, keys }: Bar, room: number, wide: Measure): readonly Part[] {
  const tight = room <= TIGHT;
  const icon = tight ? ICON_TIGHT : ICON;
  const key = (hotkey: string | undefined) => (keys && hotkey ? Math.max(20, wide(hotkey) * 0.8 + 10) + 4 : 0);
  const text = (label: string) => wide(label) + (tight ? TEXT_TIGHT : TEXT);
  const signOf = (sign: boolean) => (sign ? (tight ? SIGN_TIGHT : SIGN) : 0);
  /** The light button keeps its words and loses the rest. */
  const light = (label: string, sign: boolean, hotkey?: string): Part => (given) => text(label) + (given.has('key') ? 0 : signOf(sign) + key(hotkey));
  const quiet = (label: string, sign: boolean): Part => (given) => (sign && given.has('words') ? icon : text(label) + signOf(sign));
  const unless = (give: Give, part: Part): Part => (given) => (given.has(give) ? 0 : part(given));
  const control = (one: Control, goes: 'middle' | 'others'): Part => {
    if (one.look === 'main') return () => icon + (tight ? 0 : 4);
    const step: Part = (given) => (one.far && given.has('far') ? 0 : icon);
    return unless(goes, one.look === 'step' ? step : (given) => quiet(labelOf(one, { home, keys }, given), one.icon !== undefined)(given));
  };
  const said = (): readonly Part[] => {
    if (!saying) return finds === null ? [] : [(given) => (given.has('lines') ? FINDS : wide(given.has('finds') ? SHORT_FINDS : finds) + FOUND)];
    const { words, button } = saying;
    if (words.kind !== 'words') return [unless('lines', () => Math.max(tight ? MOVE_TIGHT : MOVE, words.kind === 'move' ? wide(`${words.number}${words.san}??`) + 8 : 0))];
    const { text: long, short = long, among = [] } = words;
    return [
      (given) => {
        const now = wide(given.has('short') ? short : long);
        // Lines are not broken in the middle, so there is a word's length to spare. They have only the room for what they say.
        if (given.has('lines')) return Math.min(now, now * 0.45 + 30) + SAID;
        return Math.max(now, ...(given.has('short') ? [] : among).map(wide)) + SAID;
      },
      ...(button ? [light(button.label, false, button.hotkey)] : []),
    ];
  };
  const back = (label: string): Part => (next ? quiet : light)(label, true);
  const all: readonly Part[] = [
    () => icon,
    ...left.map((one) => control(one, 'middle')),
    ...said(),
    ...right.map((one) => control(one, 'others')),
    ...(pencil ? [pencil === 'on' ? () => icon : unless('pencil', () => icon)] : []),
    ...(rubs ? [() => icon] : []),
    ...(turn ? [unless('turn', () => icon)] : []),
    ...(home === null ? [] : [(given: Given) => back(given.has('home') ? SHORT_HOME : home)(given)]),
    ...(next ? [(given: Given) => light(labelOf(next, { home, keys }, given), next.icon !== undefined, next.hotkey === 'Enter' ? next.hotkey : undefined)(given)] : []),
    ...(ask ? [unless('ask', (next ? quiet : light)('Ask', true))] : []),
  ];
  const gap = tight ? 0 : GAP;
  return all.map((part) => (given) => {
    const w = Math.ceil(part(given));
    return w && w + gap;
  });
}

export const lengthOf = (parts: readonly Part[], given: Given): number => parts.reduce((sum, part) => sum + part(given), ENDS);

/**
 * What goes first is missed least. How the board stands never takes the place of the buttons that belong to it, and those go
 * only where they alone are too many, as on a page beside the board of a small phone on its side.
 */
const STANDS: readonly Give[] = ['pencil', 'far', 'turn', 'home', 'finds', 'words', 'key', 'ask', 'short', 'lines', 'middle', 'others'];
/** Of two things to choose between both can be read, before anything else has its place. */
const CHOOSES: readonly Give[] = ['pencil', 'ask', 'turn', 'far', 'key', 'home', 'finds', 'words', 'short', 'lines', 'middle', 'others'];
const PASSES: readonly Give[] = ['pencil', 'far', 'middle', 'turn', 'others', 'home', 'words', 'key', 'ask', 'lines'];
/** A message about what the board had before: "You left your game" stands over a new puzzle, whose buttons are for now. */
const LEFT: readonly Give[] = ['pencil', 'far', 'short', 'key', 'turn', 'home', 'words', 'ask', 'others', 'lines', 'middle'];

/** Who has drawn something goes on with it, so the steps to both ends go before the pencil. */
const drawing = (order: readonly Give[]): readonly Give[] => ['far', ...order.filter((give) => give !== 'far')];

/** What is left out so that the rest has room: no more than it takes. */
export function givesFor(bar: Bar, room: number, wide: Measure): Given {
  const parts = partsOf(bar, room, wide);
  const passes = bar.saying !== null && bar.saying.what !== 'state';
  const left = passes && bar.saying.words.kind === 'words' && bar.saying.words.short !== undefined;
  const stays = new Set<Give>([
    // Without a light button the way to the text box is the one.
    ...(bar.next === null ? (['ask'] as const) : []),
    ...(bar.saying?.words.kind === 'words' ? (['middle', 'others'] as const) : []),
  ]);
  const stands = bar.left.some(({ short }) => short !== undefined) ? CHOOSES : STANDS;
  const usual = left ? LEFT : passes ? PASSES : stands.filter((give) => !stays.has(give));
  const order = bar.rubs ? drawing(usual) : usual;
  const given = new Set<Give>();
  const fits = () => lengthOf(parts, given) <= room;
  for (const give of order) {
    if (fits()) break;
    given.add(give);
  }
  // Something that went early is often there again once a larger thing has made room.
  for (const give of order.toReversed()) {
    if (given.delete(give) && !fits()) given.add(give);
  }
  return given;
}
