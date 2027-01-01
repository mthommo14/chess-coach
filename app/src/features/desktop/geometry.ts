// Where everything lies on the table. Pure: from the window, what there is to lie on it and what a hand has moved, to a
// rectangle for each thing. The board comes first, always as eight whole squares, and the sheets take the room beside it.
// shell/table/ takes the things there, and docs/desktop-ux.md has the table of sizes.

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
/**
 * `away` is pushed off the table: the place is where it has gone, past the edge of the window. What `rises` lies on the foot
 * of the window, so that only its upper edge is seen to go anywhere. While a finger has it, it is `sunk` by so much under that.
 * What `grows` is a sheet on a table: it becomes higher and lower little by little on its way. In a hand none does, because the
 * text box has to be over a keyboard at once.
 */
export interface Place extends Rect {
  readonly away?: true;
  readonly grows?: true;
  readonly rises?: true;
  readonly sunk?: number;
}

export type SheetName = 'talk' | 'score' | 'list';
export type SideOf = 'l' | 'r';

/** What a hand has moved. Null is the best width or height for this window. */
export interface Moved {
  readonly talk: { readonly open: boolean; readonly side: SideOf; readonly w: number | null };
  readonly score: { readonly open: boolean; readonly side: SideOf; readonly w: number | null; readonly h: number | null };
  /** Null lies there on a wide window, and nowhere else. */
  readonly list: { readonly open: boolean | null; readonly w: number | null };
  /** Which of the two is on top where they lie on one side. */
  readonly first: 'talk' | 'score';
  /** The one that was opened last, which has its place where there is none for all. */
  readonly newest: SheetName;
}

export const UNMOVED: Moved = {
  talk: { open: true, side: 'r', w: null },
  score: { open: true, side: 'l', w: null, h: null },
  list: { open: null, w: null },
  first: 'score',
  newest: 'talk',
};

export interface Frame {
  readonly width: number;
  readonly height: number;
  readonly safe?: Safe;
}

/** What the glass of a phone keeps for itself: a notch, its round corners, the bar at its foot. */
export interface Safe {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** What there is to lie on the table. */
export interface Lying {
  /** A page of the library is open, with a board of its own or without. `large` is worked on, so a phone gives it its width. */
  readonly page?: 'board' | 'large' | 'none' | null;
  /** Two sides play on the board, and have names. */
  readonly names?: boolean;
  /** A second board lies beside it. This is the side of the one that is meant, and the pill stands under that one. */
  readonly two?: SideOf | null;
  /** One step back: everything but the boards is away, and each board goes to where it hangs among all the others. */
  readonly back?: { readonly board: Rect; readonly beside: Rect | null } | null;
  /** The sheet of a phone is pulled up. */
  readonly up?: boolean;
  /** The list of a phone is open. It is only there while something is looked for in it. */
  readonly list?: boolean;
  /** The height that the keyboard of a phone leaves; null while there is none. */
  readonly typing?: number | null;
  /** The keyboard is up for a name, and not for the coach. */
  readonly naming?: boolean;
  /** The same while it is up for the menu of the pill, which then stands on it with everything else left where it lies. */
  readonly finding?: number | null;
}

/** `side` is a phone that lies on its side: the board at the left, the sheet beside it, and the pill under the one or the other. */
export type Hold = 'table' | 'phone' | 'side';

/** A grip lies between two things and is pulled; a tongue looks out from under the edge where a sheet was put away. */
export type Thing =
  | 'board' | 'beside' | 'pill' | 'leaf' | SheetName
  | 'gripTalk' | 'gripScore' | 'gripList'
  | 'tongueTalk' | 'tongueScore';

export interface Plan {
  /** The window it is for. */
  readonly frame: Frame;
  readonly hold: Hold;
  /** The side of the board: a multiple of 8. */
  readonly size: number;
  /**
   * Where the names of the two sides stand, when they are not on the scoresheet: over and under the board, or in a column at
   * its left or right, where they take nothing from its height.
   */
  readonly names: 'over' | SideOf | null;
  /**
   * Where each side's chance to win stands: in a bar at the left of the board, or laid into its front edge where nothing has
   * room beside it. Null is a board without one.
   */
  readonly bar: 'side' | 'front' | null;
  /** The scoresheet and the talk lie on one side, one over the other. */
  readonly stacked: boolean;
  /** The scoresheet lies under two boards, or would where it was put away. */
  readonly under?: boolean;
  /**
   * Pixels of the width that no board uses, because squares are whole pixels. Not there where the height limits the boards.
   */
  readonly rest?: number;
  /** Null is not there at all. */
  readonly things: Readonly<Record<Thing, Place | null>>;
}

// ---------- the numbers ----------

/** Room at the far edge for the boards that hang there, and at the foot for the pill. */
export const TOP = 44;
const FOOT = 78;
/** The front edge of the board, with its letters, and how high it is with the chances laid into it. `stage.css` has the same. */
export const EDGE = 18;
export const EDGE_WITH_BAR = 20;
/**
 * The chances at the left of the board and the numbers of the ranks between them and it. In a hand those are in the squares.
 * `stage.css` puts both 4 further out, into the gap, where the frame of a board that the coach shows something on takes that.
 */
export const BAR = 44;
const BAR_IN_HAND = 36;
/** A smaller board is only looked at, and has no room for the switch of the engine beside its chances. */
export const SMALL = 180;
/** Between two things, and to the edge of the window. */
export const GAP = 20;
export const PILL = 52;
/** A sheet on the table ends this far over the foot of the window. */
const UNDER = 20;
/** The names over and under the board, and how wide their column is beside it. `stage.css` has the same. */
export const NAMES = 34;
const NAMES_BESIDE = 160;
/** Between two sheets on one side, and the least between the pill and a sheet that reaches down to it. */
const BETWEEN = 14;
/** How far a sheet that was put away looks out from under the edge. */
const TONGUE = 14;
/** Between two boards, and the line under each that says which it is. `beside.css` has the same. */
const APART = 28;
export const LABEL = 34;
/** Under two boards the scoresheet has its head and at least three rows of moves, or it does not lie there. `score.css` has the same. */
const LEAST_UNDER = 44 + 12 + 3 * 28;

/** The least a board has on a window that is wide enough for a sheet beside it. */
export const LEAST_BOARD = 400;
/** From this width the list lies there from the beginning. */
const LIST_FROM = 1700;
/** Up to this height a phone lies on its side, and up to this width it is one. */
const SIDEWAYS_HEIGHT = 480;
const SIDEWAYS_WIDTH = 960;
/** Around everything on one. */
const SIDEWAYS_EDGE = 8;
/** The least that the talk and the pill have beside the board there, which the smallest phones still have. */
const LEAST_BESIDE = 240;
/** The narrowest pill, which still has what it needs in a game (`pillFit.ts`). */
const LEAST_PILL = 300;
/** As high as the smallest phone that is held upright. */
const LEAST_TALL = 568;
/** Narrower than this is a phone, and up to the second number a tablet that is held upright is used like one. */
const PHONE_WIDTH = 700;
const UPRIGHT_WIDTH = 1100;

/** How wide a hand can make each sheet, how wide it is by itself, and how high the scoresheet over the talk. */
export const TALK = { least: 300, most: 760, share: 0.278, from: 340, to: 520, easy: 380 } as const;
export const SCORE = { least: 168, most: 420, from: 176, to: 280, share: 0.42, low: 150, talk: 220 } as const;
export const LIST = { least: 220, most: 400, w: 272 } as const;

/**
 * What the coach's sheet needs in a hand so that four lines of its words can be read, also with the answers or the text box
 * under them. Whatever is on the board gives way to them: a review, a puzzle, a lesson and a game alike.
 */
const SHEET = {
  /** The tabs at its head. */
  head: 46,
  headOnItsSide: 44,
  /** Four lines, with what is free over them. */
  words: 4 * 25 + 12,
  /** What is asked, over one row of answers. */
  answers: 70,
  /** The text box, with its margin under it, and the same with the answers on top of it. */
  box: 68,
  boxWithAnswers: 142,
} as const;

const PHONE = {
  /** The boards that hang there, and the room of a name over the board and under it. `stage.css` has the first of the two. */
  top: 36,
  name: 30,
  nameUnder: 34,
  margin: 10,
  /** The column of the names beside a board that is small because the window is low, and how far it is from that. `stage.css` has both. */
  nameBeside: 96,
  nameApart: 10,
  /** The smallest board, from which size on it has the player's own pieces. */
  least: 96,
  /** A tablet has this share of its height for the talk. */
  share: 0.3,
  /** The board while the sheet is pulled up. */
  small: 200,
  smallOnTablet: 320,
  /** The least that the scoresheet has beside that. */
  beside: 132,
  /** The board on a page. */
  onPage: 104,
  onPageOfTablet: 160,
  /** Under a board that is worked on: the two trays with its pieces, which are larger on a tablet, and two lines under them. */
  underLarge: 200,
  underLargeOfTablet: 256,
} as const;

export const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
/** Eight whole squares. */
export const squares = (room: number) => 8 * Math.floor(Math.max(0, room) / 8);

const NOTHING: Plan['things'] = {
  board: null, beside: null, pill: null, leaf: null, talk: null, score: null, list: null,
  gripTalk: null, gripScore: null, gripList: null, tongueTalk: null, tongueScore: null,
};

/** The same thing pushed over the edge of the window on its side. */
const off = ({ y, w, h }: Rect, side: SideOf, width: number): Place => ({ x: side === 'l' ? -w - 40 : width + 40, y, w, h, away: true });

export function holdOf(frame: Frame): Hold {
  const { w, h } = freeOf(frame);
  if (h <= SIDEWAYS_HEIGHT && w > h && w <= SIDEWAYS_WIDTH) return 'side';
  return w < PHONE_WIDTH || (w <= UPRIGHT_WIDTH && h > w) ? 'phone' : 'table';
}

/**
 * How high everything is laid out. A window whose page is made four times as large is as low as a phone on its side and not
 * much wider than high, so nothing has room beside its board. It is laid out as the smallest phone, and the page scrolls.
 */
export function tallOf({ width, height }: Frame): number {
  return holdOf({ width, height }) === 'side' && width - besideSideways({ width, height }) - SIDEWAYS_EDGE < LEAST_BESIDE ? LEAST_TALL : height;
}

/** The part of the glass that is free. The margins that everything has at the sides and at the foot count for it. */
function freeOf({ width, height, safe }: Frame): Rect {
  if (!safe) return { x: 0, y: 0, w: width, h: height };
  const kept = (by: number) => Math.max(0, by - PHONE.margin);
  return { x: kept(safe.left), y: safe.top, w: width - kept(safe.left) - kept(safe.right), h: height - safe.top - kept(safe.bottom) };
}

/** Lays everything out on the free part, and puts that where it is on the glass. */
function onGlass(frame: Frame, typing: number | null, lay: (free: Frame, typing: number | null) => Plan): Plan {
  if (!frame.safe) return lay(frame, typing);
  const { width: W, height: H } = frame;
  const { x, y, w, h } = freeOf(frame);
  const plan = lay({ width: w, height: h }, typing === null ? null : typing - y);
  const put = (at: Place): Place => {
    // A sheet that goes from side to side, or down to the foot, goes under what the glass keeps there.
    const wide = at.x === 0 && at.w === w;
    return {
      ...at,
      // What was pushed over an edge is pushed over that of the glass.
      x: at.x < 0 || wide ? at.x : at.x >= w ? at.x + W - w : at.x + x,
      y: at.y >= h ? at.y + H - h : at.y + y,
      w: wide ? W : at.w,
      h: at.y + at.h === h ? H - y - at.y : at.h,
    };
  };
  return { ...plan, frame, things: mapped(plan.things, put) };
}

const mapped = (things: Plan['things'], put: (at: Place) => Place) =>
  Object.fromEntries(Object.entries(things).map(([name, at]) => [name, at && put(at)])) as unknown as Plan['things'];

export function planOf(frame: Frame, lying: Lying = {}, moved: Moved = UNMOVED): Plan {
  const plan = seatedAt(frame, lying, moved);
  if (lying.back) return steppedBack(plan, lying.back, lying.finding ?? null);
  return lying.finding == null || plan.hold === 'table' ? plan : overKeyboard(plan, lying.finding);
}

function overKeyboard({ things, ...plan }: Plan, height: number): Plan {
  return { ...plan, things: { ...things, pill: things.pill && { ...things.pill, y: height - PHONE.margin - PILL } } };
}

const seatedAt = (frame: Frame, lying: Lying, moved: Moved): Plan =>
  onGlass(frame, lying.typing ?? null, (free, typing) => {
    switch (holdOf(free)) {
      case 'phone':
        return onPhone(free, { ...lying, typing }, moved);
      case 'side':
        return onItsSide(free, { ...lying, typing });
      case 'table':
        return onTable(free, lying, moved);
    }
  });

// ---------- the table ----------

export const listOpen = ({ list }: Moved, { width }: Frame): boolean => list.open ?? width >= LIST_FROM;

function onTable(frame: Frame, lying: Lying, moved: Moved): Plan {
  const open = { talk: moved.talk.open, score: moved.score.open, list: listOpen(moved, frame) };
  const names = (['talk', 'score', 'list'] as const).filter((name) => open[name]);
  // The newest has its place first, and each of the others as long as the board keeps its own.
  const wanted = [...names].sort((a, b) => Number(b === moved.newest) - Number(a === moved.newest));
  let lie: readonly SheetName[] = [];
  let plan = seat(frame, lying, moved, lie);
  const least = Math.min(LEAST_BOARD, plan.size);
  for (const name of wanted) {
    const next = seat(frame, lying, moved, [...lie, name]);
    // Under two boards the scoresheet takes nothing from them.
    if (next.size < least && lie.length > 0 && !(name === 'score' && next.under)) continue;
    lie = [...lie, name];
    plan = next;
  }
  return lying.page ? withLeaf(frame, plan, moved) : plan;
}

/** Two boards are wider than they are high, so the scoresheet lies under them, wherever there is room enough for it. */
function seat(frame: Frame, lying: Lying, moved: Moved, lie: readonly SheetName[]): Plan {
  if (lying.two) {
    const plan = sit(frame, lying, moved, lie, true);
    if (plan.things.score!.h >= LEAST_UNDER) return plan;
  }
  return sit(frame, lying, moved, lie, false);
}

function sit(frame: Frame, lying: Lying, moved: Moved, lie: readonly SheetName[], low: boolean): Plan {
  const { width: W, height: H } = frame;
  const [talk, score, list] = (['talk', 'score', 'list'] as const).map((name) => lie.includes(name)) as [boolean, boolean, boolean];
  /** It takes from the width that the boards have. */
  const scored = score && !low;
  const two = lying.two ?? null;
  const between = two ? APART : 0;
  const count = two ? 2 : 1;
  // Two boards need the whole width, so they have the chances in their front edges.
  const [bar, edge] = two ? [0, EDGE_WITH_BAR] : [BAR, EDGE];
  const highest = H - TOP - FOOT - edge - (two ? LABEL : 0);

  // The window says how wide the talk is by itself and whether the two fit beside each other, and no edge that is pulled:
  // then the board gives way, and nothing leaps to another place under the hand.
  const wish = clamp(Math.round(W * TALK.share), TALK.from, TALK.to);
  const narrow = Math.min(wish, TALK.easy);
  /** What the window lacks for all of it beside each other. It goes with the window and not in whole squares. */
  const lack = 2 * GAP + (list ? LIST.w + GAP : 0) + SCORE.from + GAP + bar + highest * count + between + (talk ? GAP + narrow : 0) - W;
  // The list gives way before the scoresheet has to go over the talk, and then the talk. Two boards have the scoresheet
  // under them.
  const most = LIST.w - LIST.least + narrow - TALK.from;
  const inOneRow = list && talk && !two && moved.score.side !== moved.talk.side && lack <= most;
  const given = inOneRow ? Math.max(0, lack) : 0;
  const lacking = lack - given;
  const ownList = Math.max(LIST.least, LIST.w - given);
  // One that a hand has made wider leaves the board and the others their least, or one of them would have to go.
  const beyondList = 3 * GAP + bar + Math.min(LEAST_BOARD, squares(highest)) + GAP + TALK.least + (scored ? GAP + SCORE.from : 0);
  const mostOfList = inOneRow ? clamp(W - beyondList, ownList, LIST.most) : LIST.most;
  const lw = clamp(moved.list.w ?? ownList, LIST.least, mostOfList);
  const listed = list ? lw + GAP : 0;
  const room = W - 2 * GAP - listed - bar;

  /** What is left beside the largest board and a talk of this width. */
  const leftBy = (width: number) => room - squares(highest) * count - between - (talk ? width + GAP : 0) - GAP;
  /** The same with the list as wide as it is by itself. */
  const leftWith = (width: number) => leftBy(width) + (list ? lw - ownList : 0);
  const stacked = talk && scored && (moved.score.side === moved.talk.side || lacking > 0);
  // Where the window sends the scoresheet over the talk, the board and the talk stay where they were: the place that it had
  // is left free, and closes as the window gets smaller. It is as free when a hand has laid the scoresheet over the talk or
  // put it away, so that this does not move the board. Beside the list it would be a hole in the middle of the table, and two
  // boards have the scoresheet under them.
  const place = SCORE.from + GAP;
  const kept = !list && !two;
  /** The best width of the talk in this window, wherever the scoresheet is. */
  const bestOfTalk = () => {
    // It gives some of it to a scoresheet that would have no room else, and has it back by the time that the place is closed.
    if (lacking <= 0) return Math.min(wish, wish + leftWith(wish) - SCORE.from);
    return kept ? Math.round(narrow + (wish - narrow) * Math.min(1, lacking / (narrow + place - wish))) : wish;
  };
  /** How much of what is free lies across from the talk: all of it up to that place, and half of it once there is twice as much. */
  const isFree = kept && talk && (stacked || !scored);
  const share = !isFree ? 0.5 : lacking > 0 ? 1 : clamp(place / (leftWith(bestOfTalk()) + GAP), 0.5, 1);
  // A hand leaves each board its least. Where they have less by themselves already, it makes no sheet wider than that.
  const least = LEAST_BOARD * count + between;
  const mostOfTalk = (boards: number) => clamp(room - GAP - boards - (scored && !stacked ? SCORE.from + GAP : 0), TALK.least, TALK.most);
  const ownTalk = Math.min(bestOfTalk(), mostOfTalk(Math.min(LEAST_BOARD, squares(highest) * count)));
  const tw = moved.talk.w === null ? ownTalk : clamp(moved.talk.w, TALK.least, Math.max(ownTalk, mostOfTalk(least)));
  const ownScore = clamp(leftBy(tw), SCORE.from, SCORE.to);
  const beside = moved.score.w === null ? ownScore : clamp(moved.score.w, SCORE.least, clamp(room - GAP - least - (talk ? tw + GAP : 0), ownScore, SCORE.most));

  // The names stand on the scoresheet. Without it they stand at the board, where they take the least from it. Two boards
  // have their own names under them instead.
  const named = Boolean(lying.names) && !score && !two;
  const names: Plan['names'] = !named ? null : leftBy(tw) < NAMES_BESIDE ? 'over' : !talk ? moved.score.side : moved.talk.side === 'l' ? 'r' : 'l';
  const head = names === 'over' ? NAMES : 0;
  const tallest = squares(highest - 2 * head);

  const col = { l: 0, r: 0 };
  if (talk) col[moved.talk.side] = tw;
  const sideOfScore = stacked ? moved.talk.side : moved.score.side;
  if (scored && !stacked) col[sideOfScore] = beside;
  if (names === 'l' || names === 'r') col[names] = NAMES_BESIDE;
  const cols = (col.l ? col.l + GAP : 0) + (col.r ? col.r + GAP : 0);
  const b = Math.max(160, Math.min(tallest, squares((room - cols - between) / count)));

  const boards = b * count + between;
  // All of it stands in the middle, but for the place that is kept across from the talk. What is less than a row of squares
  // is at the right of the board: so the outer edges and its left one are still while it becomes smaller by whole squares, and
  // its right one only ever goes one way. Where more is free, that closes little by little, and the board is in the middle.
  // With the names at the board that is half a row at most, so that its edge at the talk is within half a row of where it was
  // with the scoresheet over that.
  const spare = Math.max(0, room - cols - boards);
  const row = 8 * count - 1;
  const rest = names && b === tallest ? Math.min(4, spare) : clamp(row - Math.floor((spare - row) / 12), 0, spare);
  const free = spare - rest;
  const across = Math.round(free * share);
  const beyond = share > 0.5 ? free - across : across;
  const [atLeft, atRight] = moved.talk.side === 'r' ? [across, beyond] : [beyond, across];
  const x0 = GAP + atLeft;
  const xl = x0 + listed;
  const bx = Math.max(GAP, xl + (col.l ? col.l + GAP : 0)) + bar;
  // What stands beside each other begins on one line, also where the board is not as high as there would be room for.
  const by = TOP + head;
  const x = { l: xl, r: Math.max(bx + boards + GAP, W - GAP - atRight - col.r) };
  const h = H - UNDER - TOP;
  const sh = clamp(moved.score.h ?? Math.round(h * SCORE.share), SCORE.low, Math.max(SCORE.low, h - SCORE.talk));
  const over = moved.first === 'score';

  const talkAt: Rect = { x: x[moved.talk.side], y: stacked && over ? TOP + sh + BETWEEN : TOP, w: tw, h: stacked ? h - sh - BETWEEN : h };
  const pillAt = H - 12 - PILL;
  const lowest = by + b + edge + LABEL + 2;
  const scoreAt: Rect = low ? { x: bx, y: lowest, w: boards, h: pillAt - BETWEEN - lowest } : stacked ? { x: x[sideOfScore], y: over ? TOP : TOP + h - sh, w: tw, h: sh } : { x: x[sideOfScore], y: by, w: beside, h: b + edge };
  const listAt: Rect = { x: x0, y: TOP, w: lw, h };
  const talkPlace: Place = talk ? { ...talkAt, grows: true } : off(talkAt, moved.talk.side, W);
  const scorePlace: Place = score ? { ...scoreAt, grows: true } : off(scoreAt, moved.score.side, W);

  // The pill stands under the middle of the board that is meant, and can be as wide as it is. In a low window it is wider
  // than the board, and goes aside for the talk and the list, which reach down to it.
  const from = (talk && moved.talk.side === 'l' ? talkAt.x + tw : list ? x0 + lw : 0) + BETWEEN;
  const to = (talk && moved.talk.side === 'r' ? talkAt.x : W) - BETWEEN;
  const span = Math.min(clamp(b, LEAST_BOARD, 640), to - from);
  const middle = Math.round((two === 'r' ? bx + b + between : bx) + b / 2 - span / 2);
  const under = two ? clamp(middle, Math.min(bx, bx + boards - span), Math.max(bx, bx + boards - span)) : middle;
  const px = clamp(under, from, to - span);
  const along = (at: Rect, side: SideOf): Rect => ({ x: side === 'l' ? at.x + at.w : at.x - GAP, y: by, w: GAP, h: b });
  const tongue = (side: SideOf, y: number): Rect => ({ x: side === 'l' ? 0 : W - TONGUE, y, w: TONGUE, h: 132 });
  return {
    frame,
    hold: 'table',
    size: b,
    names,
    bar: two ? 'front' : 'side',
    stacked,
    under: low,
    rest: b < tallest ? rest : 0,
    things: {
      ...NOTHING,
      board: { x: bx, y: by, w: b, h: b + edge },
      beside: two ? { x: bx + b + between, y: by, w: b, h: b + edge } : null,
      talk: talkPlace,
      score: scorePlace,
      list: list ? listAt : off(listAt, 'l', W),
      pill: { x: px, y: pillAt, w: span, h: PILL },
      gripTalk: talk ? along(talkAt, moved.talk.side) : null,
      gripScore: !scored ? null : stacked ? { x: scoreAt.x, y: over ? scoreAt.y + sh : scoreAt.y - BETWEEN, w: tw, h: BETWEEN } : along(scoreAt, sideOfScore),
      gripList: list ? { ...along(listAt, 'l'), y: TOP, h } : null,
      tongueTalk: talk ? null : tongue(moved.talk.side, TOP + 60),
      tongueScore: score ? null : tongue(moved.score.side, TOP + 220),
    },
  };
}

/** What a page is wide without its board: its words get no wider than this in styles/library.css, and the margins. */
const WORDS = 1160;
/** From the edge of a page to its board, with the chances between them. `leaf.css` and `library.css` have the same. */
const ON_LEAF = 22 + BAR;

/**
 * A page lies over everything but the list, with the board on it at the left. In a wide window its words are as wide as
 * they get, and the board has the rest, up to its height.
 */
function withLeaf({ width: W, height: H }: Frame, plan: Plan, moved: Moved): Plan {
  const { list, talk, score } = plan.things;
  const listed = Boolean(list && !list.away);
  const from = listed ? list!.x + list!.w + GAP : GAP;
  const h = H - UNDER - TOP;
  const tallest = h - 68 - 26 - EDGE - 172;
  // As much of the table is seen at the right of the page as at the left of the list.
  const w = Math.min(W - (listed ? list!.x : GAP) - from, Math.max(1640, tallest + WORDS));
  const leaf: Rect = { x: listed ? from : Math.round((W - w) / 2), y: TOP, w, h };
  const b = Math.max(160, squares(Math.min(tallest, Math.max(w * 0.385, w - WORDS))));
  const span = clamp(b, 300, 560);
  const board: Rect = { x: leaf.x + ON_LEAF, y: TOP + 26, w: b, h: b + EDGE };
  return {
    ...plan,
    size: b,
    names: null,
    bar: 'side',
    rest: 0,
    things: {
      ...NOTHING,
      board,
      leaf,
      list,
      gripList: plan.things.gripList,
      talk: talk && off(talk, moved.talk.side, W),
      score: score && off(score, plan.stacked ? moved.talk.side : moved.score.side, W),
      // Under the smallest boards it is wider than they are, and still lies on the page. It is as far from the foot of the
      // page as the text box is.
      pill: { x: Math.max(leaf.x + 12, Math.round(board.x + (b - span) / 2)), y: leaf.y + leaf.h - 12 - PILL, w: span, h: PILL },
    },
  };
}

/** The width of the pill while something is looked for among all the boards. */
const FINDING = 480;

/** The boards are drawn as large as they were, and only seen smaller, so that they are there again in one movement. */
function steppedBack(plan: Plan, back: NonNullable<Lying['back']>, finding: number | null): Plan {
  const { frame, hold, things } = plan;
  const { width: W, height: H } = frame;
  const { list, talk, score, leaf, beside, pill } = things;
  const right = (at: Place | null) => at && (at.away ? at : off(at, at.x + at.w / 2 < W / 2 ? 'l' : 'r', W));
  const down = (at: Place | null): Place | null => at && { ...at, y: H + 40, away: true };
  const span = Math.min(W - 2 * PHONE.margin, FINDING);
  const foot = (at: Place) => (finding !== null ? finding - PHONE.margin - PILL : hold === 'table' ? H - 12 - PILL : at.y);
  return {
    ...plan,
    things: {
      ...NOTHING,
      board: back.board,
      beside: beside && (back.beside ?? beside),
      list: right(list),
      talk: hold === 'table' ? right(talk) : down(talk),
      score: right(score),
      leaf: down(leaf),
      pill: pill && { x: Math.round((W - span) / 2), y: foot(pill), w: span, h: PILL },
    },
  };
}

// ---------- in a hand ----------

function onPhone(frame: Frame, { page = null, names = false, up = false, list = false, typing = null, naming = false }: Lying, moved: Moved): Plan {
  const { width: W, height: full } = frame;
  const H = typing ?? full;
  const tablet = W >= PHONE_WIDTH;
  const { name, nameUnder, margin } = PHONE;
  // The boards that hang over the thread are not there while somebody types to the coach (`rail.css`), so that its own can
  // still be seen.
  const top = typing === null || naming || page ? PHONE.top : margin - 2;
  const raised = up || typing !== null;
  const wide = Math.min(W - 2 * margin, 640);
  const pill: Place = { x: Math.round((W - wide) / 2), y: H - margin - PILL, w: wide, h: PILL };
  const listAt: Rect = { x: 0, y: top, w: Math.min(W, 420), h: H - top };
  const common = {
    ...NOTHING,
    list: list ? listAt : off(listAt, 'l', W),
    // The keyboard takes the foot of the window, and the text box is over it.
    pill: typing === null ? pill : { ...pill, y: full + 40, away: true as const },
  };

  if (page) {
    const large = page === 'large' && typing === null;
    const b = large ? squares(Math.min(W - (tablet ? 2 * GAP : 0), H - top - 16 - EDGE_WITH_BAR - (tablet ? PHONE.underLargeOfTablet : PHONE.underLarge) - PILL - 2 * margin)) : tablet ? PHONE.onPageOfTablet : PHONE.onPage;
    const at: Rect = large ? { x: Math.round((W - b) / 2), y: top + 8, w: b, h: b + EDGE_WITH_BAR } : { x: W - 16 - b, y: top + 16, w: b, h: b + EDGE_WITH_BAR };
    // The page begins under a board that is worked on, and never slides over it.
    const y = large ? at.y + at.h + 8 : top;
    return {
      frame,
      hold: 'phone',
      size: b,
      names: null,
      bar: 'front',
      stacked: false,
      things: { ...common, board: page !== 'none' && typing === null ? at : off(at, 'r', W), leaf: { x: 0, y, w: W, h: H - y }, talk: { x: 0, y: full + 30, w: W, h: H - top, away: true }, score: null },
    };
  }

  // A tablet has room for the scoresheet beside the board. A phone has it there only while the board is small.
  const scored = tablet ? moved.score.open : raised;
  const beside = tablet && scored ? SCORE.least + GAP : 0;
  const named = names && !raised && !scored;
  const overPill = H - PILL - 2 * margin;
  const words = SHEET.head + SHEET.words;
  const room = overPill - top - EDGE_WITH_BAR - Math.max(words + SHEET.answers, tablet ? Math.round(H * PHONE.share) : 0);
  const across = W - (tablet ? 2 * GAP : 0) - beside;
  const plain = squares(Math.min(across, room - 8 - 12));
  const underName = squares(Math.min(across, room - name - nameUnder));
  // In a low window the two names would take a third of what is left for the board, which is narrower than the window there.
  const besideNames = PHONE.nameApart + PHONE.nameBeside;
  const beforeNames = tablet ? 0 : Math.min(plain, squares(W - 16 - besideNames));
  const at: Plan['names'] = !named ? null : beforeNames > underName ? 'r' : 'over';
  const low = Math.max(PHONE.least, at === null ? plain : at === 'over' ? underName : beforeNames);
  // On the narrowest phone the scoresheet beside it still has room for a move of each side.
  const most = tablet ? PHONE.smallOnTablet : Math.min(PHONE.small, H * 0.36, W - 36 - PHONE.beside);
  const small = squares(Math.min(most, (typing === null ? overPill - SHEET.boxWithAnswers : H - SHEET.box) - top - EDGE_WITH_BAR - 14 - words));
  // Too little is left under a keyboard for a board and words, and the words are what is written about.
  const gone = raised && small < PHONE.least;
  const b = raised ? Math.max(PHONE.least, small) : low;
  const y = gone ? top : raised ? top + 2 : top + (at === 'over' ? name : 8);
  const x = raised ? (tablet ? GAP : 12) : tablet && scored ? GAP : Math.round((W - b - (at === 'r' ? besideNames : 0)) / 2);
  const board: Rect = { x, y, w: b, h: b + EDGE_WITH_BAR };
  const under = gone ? top : y + b + EDGE_WITH_BAR + (at === 'over' ? nameUnder : 12);
  const right = x + b + (tablet ? GAP : 12);
  const score: Rect = { x: right, y, w: Math.max(PHONE.beside, W - right - (tablet ? GAP : 12)), h: b + EDGE_WITH_BAR };
  return {
    frame,
    hold: 'phone',
    size: b,
    names: at,
    bar: 'front',
    stacked: false,
    things: {
      ...common,
      board: gone ? off(board, 'l', W) : board,
      talk: { x: 0, y: under, w: W, h: H - under, rises: true },
      score: scored && !gone ? score : off(score, 'r', W),
    },
  };
}

/**
 * The board there, and how wide the column is that it stands in. Where the sheet would be too low over the pill, the pill lies
 * under the board, in a column that has the width for it, and the sheet has all of the height.
 */
function sideways({ width: W, height: H }: Frame): { readonly b: number; readonly column: number; readonly under: boolean } {
  const edge = SIDEWAYS_EDGE;
  const needs = SHEET.headOnItsSide + SHEET.words + SHEET.boxWithAnswers;
  const under = H - PILL - 3 * edge < needs && W - 12 - LEAST_PILL - 2 * edge >= LEAST_BESIDE;
  const b = squares(H - 2 * edge - EDGE_WITH_BAR - (under ? PILL + edge : 0));
  return { b, under, column: under ? Math.max(LEAST_PILL, b) : b };
}
/** Where what lies beside that begins. */
function besideSideways(frame: Frame): number {
  const { column, under } = sideways(frame);
  return 12 + column + (under ? SIDEWAYS_EDGE : 12);
}

function onItsSide(frame: Frame, { page = null, list = false, typing = null }: Lying): Plan {
  const { width: W, height: full } = frame;
  const H = typing ?? full;
  const edge = SIDEWAYS_EDGE;
  const listAt: Rect = { x: 0, y: 0, w: 360, h: H };
  const common = { ...NOTHING, list: list ? listAt : off(listAt, 'l', W) };
  if (page) {
    const small = squares(Math.min(full - 2 * edge - EDGE_WITH_BAR - PILL - 12, W * 0.36));
    return {
      frame,
      hold: 'side',
      size: small,
      names: null,
      bar: 'front',
      stacked: false,
      things: { ...common, leaf: { x: 0, y: 0, w: W, h: H }, board: { x: 12, y: edge, w: small, h: small + EDGE_WITH_BAR }, pill: { x: 12, y: full - edge - PILL, w: small, h: PILL } },
    };
  }
  if (typing !== null) {
    // The board is as high as what the keyboard leaves, and the sheet goes down to the keys. Its head waits (`pull.css`).
    const b = Math.max(PHONE.least, squares(H - 2 * edge - EDGE_WITH_BAR));
    const x = 12 + b + 12;
    const w = W - x - edge;
    return {
      frame,
      hold: 'side',
      size: b,
      names: null,
      bar: 'front',
      stacked: false,
      things: { ...common, board: { x: 12, y: edge, w: b, h: b + EDGE_WITH_BAR }, talk: { x, y: edge, w, h: H - edge }, pill: { x, y: full + 40, w, h: PILL, away: true } },
    };
  }
  const { b, column, under } = sideways(frame);
  // The bar has room in the column of the pill where the board does not fill that.
  const more = Math.max(0, b + BAR_IN_HAND - column);
  const bar = W - besideSideways(frame) - more - edge >= LEAST_BESIDE ? BAR_IN_HAND : 0;
  const wide = column + (bar && more);
  const x = besideSideways(frame) + (bar && more);
  const w = W - x - edge;
  const pill: Rect = { x: under ? 12 : x, y: H - edge - PILL, w: under ? wide : w, h: PILL };
  return {
    frame,
    hold: 'side',
    size: b,
    names: null,
    bar: bar ? 'side' : 'front',
    stacked: false,
    things: {
      ...common,
      board: { x: 12 + bar + Math.round((wide - bar - b) / 2), y: edge, w: b, h: b + (bar ? EDGE : EDGE_WITH_BAR) },
      talk: { x, y: edge, w, h: (under ? H : pill.y) - 2 * edge },
      pill,
    },
  };
}

// ---------- between two plans ----------

/** On the way from one plan to another, as while a finger pulls: 0 is the first and 1 the second. */
export function between(a: Rect, b: Rect, share: number): Rect {
  const at = (from: number, to: number) => from + (to - from) * share;
  return { x: at(a.x, b.x), y: at(a.y, b.y), w: at(a.w, b.w), h: at(a.h, b.h) };
}

// ---------- before there is an app ----------

/** Up to this height the first visit has a smaller board on a phone, so that all four answers are seen. `first.css` has the same. */
const FIRST_LOW = 800;
/** Up to this one what is said over them is set smaller as well. */
const FIRST_LOWEST = 640;
/** The name over the board, and the line under it. */
const FIRST_NAME = 44;
const FIRST_UNDER = 32;
/** What a question with its field needs over the keyboard of a phone, and the edge of the board with it. */
const FIRST_TYPED = 368;

/** The page of a first visit and of signing in: a board, a line under it, and one sheet with a question. */
export const planAlone = (frame: Frame, typing: number | null = null): Plan => onGlass(frame, typing, alonePlan);

function alonePlan(frame: Frame, typing: number | null): Plan {
  const { width: W, height: full } = frame;
  const hold = holdOf(frame);
  const alone = (size: number, x: number, y: number, talk: Rect): Plan => ({ frame, hold, size, names: null, bar: null, stacked: false, things: { ...NOTHING, board: { x, y, w: size, h: size + EDGE }, talk } });
  if (hold === 'table') {
    const tw = clamp(Math.round(W * 0.34), TALK.from, 560);
    const tallest = squares(full - TOP - GAP - EDGE - FIRST_UNDER);
    const b = Math.min(tallest, squares(W - 3 * GAP - tw));
    const x = Math.round((W - b - GAP - tw) / 2);
    return alone(b, x, TOP, { x: x + b + GAP, y: TOP, w: tw, h: full - TOP - GAP });
  }
  if (hold === 'side') {
    const b = squares(full - 16 - EDGE);
    const x = 12 + b + 12;
    return alone(b, 12, 8, { x, y: 8, w: W - x - 8, h: (typing ?? full) - 16 });
  }
  const H = typing ?? full;
  const line = typing !== null || full <= FIRST_LOW ? 8 : FIRST_UNDER;
  const low = typing !== null ? H - FIRST_TYPED : full - (full <= FIRST_LOWEST ? 408 : full <= FIRST_LOW ? 440 : 416);
  const b = Math.max(PHONE.least, squares(Math.min(W, low)));
  const y = typing !== null ? 8 : FIRST_NAME;
  const under = y + b + EDGE + line;
  return alone(b, Math.round((W - b) / 2), y, { x: 0, y: under, w: W, h: H - under });
}
