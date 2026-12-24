// The first screen: what is seen from the first moment until the app stands. `dev/first-screen.js` has drawn its parts with
// our own components and put them into the page, and packs this file, with what it imports, into the page beside them. So
// everything here is on its way to everybody before anything else: it stays small, and imports nothing that is large.
//
// It takes the frame that is right for whoever is here, lays it with geometry.ts, and gives way as soon as the app has
// drawn itself. Where it cannot know what the app will show, it shows the bare table, because a frame that jumps is worse
// than none.
import { chosenPlayer, NOBODY } from '@/api/player';
import { isLightSquare, squareToCell } from '@/features/board/geometry';
import { dayOf } from '@/features/signin/day';
import { sessionHolds } from '@/features/signin/session';
import { inviteSecret } from '@/features/signin/signInText';
import { fields } from '@/lib/check';

import { DEFAULT_APPEARANCE, KEY as LOOK, parseAppearance, wornColor } from '../appearance';
import { holdOf, planAlone, planOf, type Lying, type Plan, type Thing } from '../geometry';
import { KEY as TABLE, parseMoved } from '../shell/table/kept';
import { makeMover } from '../shell/table/mover';
import { sideOf } from '../shell/table/moving';
import { onViewport, viewportNow } from '../shell/viewport';
import { indexKey, noteKey, readNote, sumOf, threadKey, type BoardNote, type Note } from './note';

/** What is right for whoever is here: their own table, the first visit, or the way in. */
type Scene = { readonly kind: 'app'; readonly note: Note } | { readonly kind: 'page'; readonly view: string } | { readonly kind: 'first' | 'signIn' };

const page = document.documentElement;
const root = document.getElementById('root')!;
/** What the frames are drawn into. It lies over the app, which is under it until everything of it is there. */
const screen = document.getElementById('first-screen')!;

const parsed = (key: string, from: Storage = localStorage): unknown => {
  try {
    return JSON.parse(from.getItem(key) ?? 'null');
  } catch {
    return null; // unreadable, or no storage
  }
};
const written = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

// ---------- who is here, and where ----------

/** The parts are in the page by their names. What dev/first-screen.js knows of them is written on the first one. */
const part = (name: string) => document.querySelector<HTMLTemplateElement>(`template[data-frame="${name}"]`);
const told = (name: string): unknown => JSON.parse(part('app-table')!.dataset[name]!);

/** The thread that the app will open: that of this entry of the history, that of the address, or the one this window had. */
function threadHere(): string | null {
  const place = fields(fields(history.state).place);
  const spot = fields(place.spot);
  if (typeof spot.thread === 'string') return spot.thread;
  const named = /^\/thread\/([^/]+)$/.exec(location.pathname)?.[1];
  if (named) return named;
  const here = parsed(indexKey(), sessionStorage) ?? fields(parsed(indexKey())).active;
  return typeof here === 'string' ? here : null;
}

/** The note, when it is about what the app will show now. */
function noteHere(): Note | null {
  const note = readNote(written(noteKey()));
  if (!note || note.thread !== threadHere() || note.sum !== sumOf(written(threadKey(note.thread)) ?? '')) return null;
  // The bare address goes on where it was.
  return note.path === location.pathname || (location.pathname === '/' && !fields(history.state).place) ? note : null;
}

/** Undefined while only the server can say. Null is nothing but the table. */
function sceneNow(): Scene | null | undefined {
  const hosted = page.dataset.hosted === 'yes';
  const who = chosenPlayer();
  if (inviteSecret(location.pathname, location.hash) !== null) return null;
  if (who === NOBODY) return hosted ? null : { kind: 'first' };
  if (hosted && !sessionHolds()) return { kind: 'signIn' };
  if (!hosted && written(indexKey()) === null) return undefined;
  return appHere();
}

function appHere(): Scene | null {
  const note = noteHere();
  if (note) return { kind: 'app', note };
  const view = /^\/([a-z]+)\/?$/.exec(location.pathname)?.[1];
  if (view && (told('views') as string[]).includes(view)) return { kind: 'page', view };
  // Nothing was ever kept of this player here, so the app begins as it does for everybody.
  return written(indexKey()) === null && location.pathname === '/' ? { kind: 'app', note: told('note') as Note } : null;
}

// ---------- drawing ----------

const SCALES = new Set<Thing>(['board', 'beside']);

/** Lays the things of a frame where the plan has them, and takes away what is not there. */
function lay(app: HTMLElement, { things }: Plan) {
  for (const node of app.querySelectorAll<HTMLElement>('[data-thing]')) {
    const name = node.dataset.thing as Thing;
    const place = things[name];
    if (!place || place.away) node.remove();
    else makeMover(node, SCALES.has(name)).lay(place, 'now', true);
  }
}

/** Makes a drawn board as large as it is here. What stands on it says its column and its row. */
function size(stage: Element, side: number) {
  const cell = side / 8;
  const wrap = stage.querySelector<HTMLElement>('.board-wrap')!;
  wrap.style.width = wrap.style.height = `${side}px`;
  wrap.style.setProperty('--cell', `${cell}px`);
  for (const node of wrap.querySelectorAll<HTMLElement>('[data-at]')) {
    const [col, row] = node.dataset.at!.split(' ').map(Number) as [number, number];
    node.style.transform = `translate(${col * cell}px, ${row * cell}px)`;
  }
}

/** Puts a position on a drawn board, with pieces and marks like those that stand on it. */
function put(stage: Element, { fen, turned, last, check, weighed }: BoardNote, art: Note['art']) {
  const side = turned ? 'black' : 'white';
  const at = (node: Element, square: string) => {
    const { col, row } = squareToCell(square, side);
    (node as HTMLElement).dataset.at = `${col} ${row}`;
  };
  const pieces = new Map([...stage.querySelectorAll('.desk [data-piece]')].map((node) => [(node as HTMLElement).dataset.piece!, node]));
  const first = pieces.values().next().value!;
  const ground = first.parentElement!;
  const set = (code: string, square: string) => {
    const node = pieces.get(code)!.cloneNode(true) as HTMLElement;
    if (art) node.querySelector('img')!.src = art[code]!;
    at(node, square);
    ground.append(node);
  };
  for (const node of pieces.values()) node.remove();
  (fen ?? '').split(' ')[0]!.split('/').forEach((row, down) => {
    let col = 0;
    for (const one of row) {
      if (/\d/.test(one)) col += Number(one);
      else if (col < 8) {
        set((one === one.toUpperCase() ? 'w' : 'b') + one.toUpperCase(), `${'abcdefgh'[col]}${8 - down}`);
        col += 1;
      }
    }
  });
  const under = stage.querySelector('.desk .under')!;
  const marks = new Map([...under.children].map((node) => [node.getAttribute('data-mark')!, node]));
  under.replaceChildren();
  const mark = (name: string, square: string) => {
    const node = marks.get(name)!.cloneNode(true) as HTMLElement;
    node.classList.remove('on-l', 'on-d');
    node.classList.add(isLightSquare(square) ? 'on-l' : 'on-d');
    at(node, square);
    under.append(node);
  };
  if (fen) for (const square of last ?? []) mark('last', square);
  if (fen && check) mark('check', check);
  if (turned) for (const row of stage.querySelectorAll('.ranks, .files')) row.append(...[...row.children].reverse());
  stage.querySelector('.edge')!.classList.toggle('weighed', weighed);
}

const frame = (name: string) => (part(name)!.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;

/** The player's own table: every sheet where they have it, with nothing on it yet, and the board as they left it. */
function drawApp({ lying, board, beside, table, color, art, view }: Note): HTMLElement | null {
  const { above: _, ...glass } = viewportNow();
  const hold = holdOf(glass);
  // What lies on a phone and on a table is not always the same: a second board, or that of a page.
  if (table !== (hold === 'table') && (view || lying.two)) return null;
  const moved = parseMoved(parsed(TABLE));
  const plan = planOf(glass, lying as Lying, moved);
  const app = frame(`app-${hold}`);
  // One is drawn for each edge of the window.
  for (const name of ['talk', 'score'] as const) app.querySelector(`[data-tongue="${name}"]:not(.${sideOf(name, plan, moved)})`)?.remove();
  if (view) app.dataset.page = view;
  const main = app.querySelector<HTMLElement>('.stage')!;
  main.dataset.thread = color;
  if (beside) {
    const second = main.cloneNode(true) as HTMLElement;
    second.dataset.thing = 'beside';
    put(second, beside, art);
    size(second, plan.size);
    main.after(second);
  }
  put(main, board, art);
  size(main, plan.size);
  const leaf = app.querySelector<HTMLElement>('[data-thing="leaf"]')!;
  if (view) {
    leaf.dataset.page = view;
    leaf.style.setProperty('--b', `${plan.size}px`);
    if (lying.page === 'board') leaf.dataset.boarded = '';
  }
  // Only where the bar is as long as its place it is certain how long it is.
  const { pill } = plan.things;
  if (pill && pill.w > (told('bar') as number)) app.querySelector('[data-thing="pill"]')!.remove();
  lay(app, plan);
  page.dataset.thread = color;
  return app;
}

/** A page of the library that the app has not been at: the sheet of it, and a board that nobody can say anything about yet. */
function drawPage(view: string): HTMLElement | null {
  const table = holdOf(viewportNow()) === 'table';
  const { color } = told('note') as Note;
  const empty: BoardNote = { fen: null, turned: false, last: null, check: null, weighed: false };
  return drawApp({ path: '', thread: '', sum: '', color, table, view, lying: { page: table ? 'board' : 'none', names: false, two: null }, board: empty, beside: null, art: null });
}

/** The first visit and the way in are the same for everybody, but for the wood, the pieces, and the opening of the day. */
function drawAlone(kind: 'first' | 'signIn'): HTMLElement | null {
  const { above: _, ...glass } = viewportNow();
  const plan = planAlone(glass);
  const app = frame(`${kind}-${plan.hold}`);
  const look = parseAppearance(parsed(LOOK));
  const stage = app.querySelector<HTMLElement>('.stage')!;
  if (kind === 'signIn') {
    const openings = told('openings') as readonly { readonly name: string; readonly fen: string; readonly last: readonly [string, string] }[];
    const { name, fen, last } = openings[dayOf(new Date()) % openings.length]!;
    put(stage, { fen, last, turned: false, check: null, weighed: false }, null);
    app.querySelector('.under-it')!.textContent = name;
  }
  if (look.pieces !== DEFAULT_APPEARANCE.pieces) {
    // The set that comes with the app is in the app, and the others are files.
    for (const image of app.querySelectorAll('img')) image.src = image.getAttribute('src')!.replace(`/${DEFAULT_APPEARANCE.pieces}/`, `/${look.pieces}/`);
    if (look.pieces === 'classic') for (const image of app.querySelectorAll('img')) image.remove();
  }
  size(stage, plan.size);
  lay(app, plan);
  page.dataset.thread = wornColor(look, (told('note') as Note).color);
  return app;
}

function draw(scene: Scene) {
  const app = scene.kind === 'app' ? drawApp(scene.note) : scene.kind === 'page' ? drawPage(scene.view) : drawAlone(scene.kind);
  screen.replaceChildren(...(app ? [app] : []));
}

// ---------- and gone ----------

const TO_PRESS = 'button, input, textarea, .desk';

/** What was pressed last while only this was there, and where. The app is asked for the same thing at that place when it stands. */
interface Pressed {
  readonly x: number;
  readonly y: number;
  readonly what: string;
}

/** The part of the page that can be pressed at this place, among those that `within` has. */
const partAt = (x: number, y: number, within: Element) =>
  [...within.querySelectorAll<HTMLElement>(TO_PRESS)].findLast((one) => {
    const { left, right, top, bottom } = one.getBoundingClientRect();
    return x >= left && x < right && y >= top && y < bottom;
  });

/** Two parts are the same when they are the same kind of thing and say the same. */
const saysOf = (one: HTMLElement) => (one.matches('.desk') ? 'board' : `${one.tagName} ${one.textContent}`);

export function begin() {
  let pressed: Pressed | null = null;
  let scene: Scene | null | undefined;
  /** Something that cannot be drawn is no reason to have no app. */
  const show = (what: () => Scene | null | undefined) => {
    try {
      scene = what();
      if (scene) draw(scene);
    } catch {
      scene = null;
      screen.replaceChildren();
    }
  };
  // A phone is turned, or a window made larger, before the app is there.
  const leave = onViewport(() => {
    if (scene) show(() => scene);
  });
  const onPress = ({ clientX: x, clientY: y }: MouseEvent) => {
    const what = partAt(x, y, screen);
    pressed = what ? { x, y, what: saysOf(what) } : null;
  };
  addEventListener('click', onPress, true);

  const over = () => {
    watch.disconnect();
    leave();
    removeEventListener('click', onPress, true);
    screen.remove();
    if (pressed) requestAnimationFrame(() => pressAgain(pressed!));
  };
  const watch = new MutationObserver(() => {
    if (root.firstElementChild) over();
  });
  watch.observe(root, { childList: true });
  // Without the app a table that nobody can touch would stand there for ever.
  addEventListener('error', ({ target }) => target instanceof HTMLScriptElement && screen.replaceChildren(), true);

  show(sceneNow);
  if (scene === undefined) {
    document.addEventListener('readystatechange', () => {
      // The head of the page has asked who is here by now. The app reads the same answer, so this one takes a copy.
      window.early?.asked['/health']?.then((answer) => answer.clone().json()).then(
        ({ players }: { readonly players: readonly unknown[] }) => {
          if (root.firstElementChild === null && scene === undefined) show(() => (players.length === 0 ? { kind: 'first' } : appHere()));
        },
        () => undefined,
      );
    }, { once: true });
  }
}

/** Presses it now. A square is taken as with the keyboard, because the board follows a real hand from its press to its release. */
function pressAgain({ x, y, what }: Pressed) {
  const there = partAt(x, y, root);
  if (!there || saysOf(there) !== what) return;
  const square = there.matches('.desk') ? [...there.querySelectorAll<HTMLElement>('[data-square]')].find((one) => {
    const { left, right, top, bottom } = one.getBoundingClientRect();
    return x >= left && x < right && y >= top && y < bottom;
  }) : null;
  (square ?? there).focus({ preventScroll: true });
  if (square) square.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  else there.click();
}
