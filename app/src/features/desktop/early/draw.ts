// The first screen: what is seen from the first moment until the app stands. `dev/first-screen.js` has drawn its parts with
// our own components and put them into the page, and packs this file, with what it imports, into the page beside them. So
// everything here is on its way to everybody before anything else: it stays small, and imports nothing that is large.
//
// It takes the frame that is right for whoever is here, lays it with geometry.ts, and gives way as soon as the app has
// drawn itself. Where it cannot know what the app will show, it shows the bare table, because a frame that jumps is worse
// than none.
import { codeWords, isFault, keepError } from '@/api/broken';
import { chosenPlayer, NOBODY } from '@/api/player';
import { isLightSquare, squareToCell } from '@/features/board/geometry';
import { dayOf } from '@/features/signin/day';
import { readPending } from '@/features/signin/pending';
import { isNewHere, knownHere, sessionHolds } from '@/features/signin/session';
import { fields, list } from '@/lib/check';

import { KEY as LOOK, parseAppearance, wornColor } from '../appearance';
import { holdOf, planAlone, planOf, SMALL, type Lying, type Plan, type Thing } from '../geometry';
import { KEY as TABLE, parseMoved } from '../shell/table/kept';
import { makeMover } from '../shell/table/mover';
import { sideOf } from '../shell/table/moving';
import { onViewport, viewportNow } from '../shell/viewport';
import type { ThreadColor } from '../threads';
import { keptArt } from './art';
import { indexKey, noteKey, readNote, seenIn, sumOf, threadKey, type BoardNote, type Note } from './note';
import { drawPicture, scrollBack, UNSEEN } from './picture';

/** What is right for whoever is here: their own table, the first visit, or the way in. */
type Scene =
  | { readonly kind: 'app'; readonly note: Note }
  | { readonly kind: 'page'; readonly view: string; readonly color: ThreadColor }
  | { readonly kind: 'first' | 'signIn' };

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

/** Whether the note is about what the app will show now. The bare address goes on where it was. */
const isHere = ({ path, thread, sum }: Note) =>
  sum === sumOf(written(threadKey(thread)) ?? '') && (path === location.pathname || (location.pathname === '/' && !fields(history.state).place));

/** Undefined while only the server can say. Null is nothing but the table. */
function sceneNow(): Scene | null | undefined {
  const hosted = page.dataset.hosted === 'yes';
  const who = chosenPlayer();
  if (who === NOBODY) return hosted ? null : firstVisit();
  if (hosted && !sessionHolds()) return isNewHere() ? firstVisit() : { kind: 'signIn' };
  if (!hosted && written(indexKey()) === null) return undefined;
  return appHere();
}

/** Who has made a move without an answer to anything, or begun to write, finds that again, and is asked something else. */
function firstVisit(): Scene | null {
  const id = parsed(indexKey(NOBODY), sessionStorage) ?? fields(parsed(indexKey(NOBODY))).active;
  const { boards, draft } = fields(typeof id === 'string' ? parsed(threadKey(id, NOBODY)) : null);
  const isNew = list(boards).every((board) => {
    const { line, orientation } = fields(board);
    const { start, moves } = fields(line);
    return start === told('start') && list(moves).length === 0 && orientation === 'white';
  });
  return isNew && !draft ? { kind: 'first' } : null;
}

/** Of a thread that nothing is known of not even the wood is known, and a board that changes its color is worse than none. */
function appHere(): Scene | null {
  const note = readNote(written(noteKey()));
  if (!note || note.thread !== threadHere()) return null;
  if (isHere(note)) return { kind: 'app', note };
  const view = /^\/([a-z]+)\/?$/.exec(location.pathname)?.[1];
  return view && (told('views') as string[]).includes(view) ? { kind: 'page', view, color: note.color } : null;
}

// ---------- drawing ----------

const SCALES = new Set<Thing>(['board', 'beside']);
/** What the player has chosen for the look of it. */
const looks = () => parseAppearance(parsed(LOOK));

/** Lays the things of a frame where the plan has them, and takes away what is not there. */
function lay(app: HTMLElement, { things, size: side }: Plan) {
  for (const node of app.querySelectorAll<HTMLElement>('[data-thing]')) {
    const name = node.dataset.thing as Thing;
    const place = things[name];
    if (!place || place.away) node.remove();
    else makeMover(node, SCALES.has(name)).lay(place, 'now', side);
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
function put(stage: Element, { fen, turned, last, check }: BoardNote) {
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
}

/** Has the bar of the chances where it is in this plan, or only the switch of an engine that is off. What they are nobody knows yet. */
function weigh(stage: Element, { turned }: BoardNote, { bar, size: side }: Plan) {
  const [chances, shares, engine] = ['.chances', '.shares', '.engine'].map((what) => stage.querySelector<HTMLElement>(what)!) as [HTMLElement, HTMLElement, HTMLElement];
  stage.querySelector<HTMLElement>('.on-stage')!.dataset.bar = bar!;
  for (const one of [chances, shares]) one.classList.toggle('across', bar === 'front');
  shares.dataset.near = turned ? 'black' : 'white';
  if (!looks().engine) {
    engine.setAttribute('aria-checked', 'false');
    shares.parentElement!.remove();
  }
  if (side < SMALL) engine.remove();
}

const FILE = /^\/pieces\/([a-z]+)\/([wb][PNBRQK])\.svg$/;
/** The files that the app will show, so that they are there as soon as it is. */
const ahead = new Map<string, HTMLImageElement>();

/**
 * Gives every piece the picture of this set, or of the one that it is from. Those that are kept here are seen at once, and
 * not only when the browser finds a moment for a file, for it has none while it reads the app.
 */
function dress(app: Element, all?: string) {
  const art = keptArt();
  // Every small board has them again.
  const data = new Map(Object.entries(art?.drawn ?? {}).map(([code, drawn]) => [code, `data:image/svg+xml,${encodeURIComponent(drawn)}`]));
  for (const image of app.querySelectorAll('img, image')) {
    const name = image.localName === 'img' ? 'src' : 'href';
    const [, from, code] = FILE.exec(image.getAttribute(name) ?? '') ?? [];
    if (code === undefined) continue;
    const set = all ?? from!;
    const drawn = art?.set === set ? data.get(code) : undefined;
    const file = `/pieces/${set}/${code}.svg`;
    if (drawn === undefined && set === 'classic') image.remove();
    else image.setAttribute(name, drawn ?? file);
    if (set === 'classic' || ahead.has(file)) continue;
    ahead.set(file, new Image());
    ahead.get(file)!.src = file;
  }
}

const frame = (name: string) => (part(name)!.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;

/** The picture that is on show, when it is whole. */
let seen: string | null = null;

/** The whole page as it was seen last, where the app begins with just that. What speaks of a day stands empty on another one. */
function drawSeen({ picture, thread, color }: Note): HTMLElement | null {
  seen = null;
  try {
    if (!picture || picture.of !== seenIn(thread, viewportNow())) return null;
    const app = drawPicture(picture.drawn);
    if (picture.day === new Date().toDateString()) seen = picture.drawn;
    else for (const one of app.querySelectorAll('.app > .sheet, .app > .leaf')) one.replaceChildren();
    dress(app);
    page.dataset.thread = color;
    return app;
  } catch {
    return null; // not what was written there
  }
}

/** The player's own table: every sheet where they have it, with nothing on it yet, and the board as they left it. */
function drawApp({ lying, board, beside, table, color, view }: Note): HTMLElement | null {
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
    put(second, beside);
    weigh(second, beside, plan);
    size(second, plan.size);
    main.after(second);
  }
  put(main, board);
  weigh(main, board, plan);
  size(main, plan.size);
  dress(app, looks().pieces);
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
function drawPage(view: string, color: ThreadColor): HTMLElement | null {
  const table = holdOf(viewportNow()) === 'table';
  const empty: BoardNote = { fen: null, turned: false, last: null, check: null };
  return drawApp({ path: '', thread: '', sum: '', color, table, view, lying: { page: table ? 'board' : 'none', names: false, two: null }, board: empty, beside: null, picture: null });
}

/** The first visit and the way in are the same for everybody, but for the wood, the pieces, and the opening of the day. */
function drawAlone(kind: 'first' | 'signIn'): HTMLElement | null {
  const { above: _, ...glass } = viewportNow();
  const plan = planAlone(glass);
  const app = frame(`${kind}-${plan.hold}`);
  const stage = app.querySelector<HTMLElement>('.stage')!;
  if (kind === 'signIn') {
    const openings = told('openings') as readonly { readonly name: string; readonly fen: string; readonly last: readonly [string, string] }[];
    const { name, fen, last } = openings[dayOf(new Date()) % openings.length]!;
    put(stage, { fen, last, turned: false, check: null });
    app.querySelector('.under-it')!.textContent = name;
    // What the door says to somebody it has not seen before is wrong for who waits for a code, or was here last month.
    if (readPending() || knownHere()) app.querySelector('.hello')!.replaceChildren();
  }
  size(stage, plan.size);
  dress(app, looks().pieces);
  lay(app, plan);
  page.dataset.thread = wornColor(looks(), told('color') as ThreadColor);
  return app;
}

function draw(scene: Scene) {
  const app = scene.kind === 'app' ? (drawSeen(scene.note) ?? drawApp(scene.note)) : scene.kind === 'page' ? drawPage(scene.view, scene.color) : drawAlone(scene.kind);
  screen.replaceChildren(...(app ? [app] : []));
  scrollBack(screen);
  together();
}

/** On a first visit the pictures of the pieces come over the network one by one. The pieces are set up all at once. */
function together() {
  const waits = [...screen.querySelectorAll<HTMLImageElement>('.pc img:not([src^="data:"])')].filter((image) => !image.complete);
  const come = () => screen.toggleAttribute('data-waits', waits.some((image) => image.isConnected && !image.complete));
  for (const image of waits) image.onload = image.onerror = come;
  come();
}

// ---------- and gone ----------

const TO_PRESS = 'button, input, textarea, .desk';
/** So long at the most the app stands behind this for its pieces, and for its answers. */
const LATE_MS = 500;
const BEHIND_MS = 4000;

/**
 * What has been here all the time does not come in now, and nothing is on its way that was there. What waits before it comes,
 * such as a sign that something loads, still does.
 */
function settle() {
  for (const one of document.getAnimations?.() ?? []) {
    const { delay, endTime } = one.effect!.getComputedTiming();
    if (delay === 0 && endTime !== Infinity) one.finish();
  }
}

/** What was pressed last while only this was there, and where. The app is asked for the same thing at that place when it stands. */
interface Pressed {
  readonly x: number;
  readonly y: number;
  readonly what: string;
}

/** What a finger at this place is on. The first screen is passed by, as nobody can reach it. */
const partAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>(TO_PRESS) ?? null;
/** The same on the first screen: only the browser knows what lies over what. */
function drawnAt(x: number, y: number): HTMLElement | null {
  screen.removeAttribute('inert');
  const there = partAt(x, y);
  screen.setAttribute('inert', '');
  return there;
}

/** Two parts are the same when they are the same kind of thing, and what is seen on them says the same. */
function saysOf(one: HTMLElement): string {
  if (one.matches('.desk')) return 'board';
  const whole = one.cloneNode(true) as HTMLElement;
  for (const node of whole.querySelectorAll(UNSEEN)) node.remove();
  return `${one.tagName} ${whole.textContent}`;
}

/** What stands in place of an app that did not come. One that stops later says so itself (shell/ErrorBoundary.tsx). */
function withoutApp(): HTMLElement {
  const all = document.createElement('div');
  all.className = 'cc no-app';
  all.innerHTML = '<div class="broken" role="alert"><h1>ChessBrain could not be loaded.</h1><div class="acts"><button type="button" class="btn ink">Load it again</button></div><p class="report"></p></div>';
  all.querySelector('button')!.onclick = () => location.reload();
  return all;
}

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
    const what = drawnAt(x, y);
    pressed = what ? { x, y, what: saysOf(what) } : null;
  };
  addEventListener('click', onPress, true);

  /** The app is seen in place of this. It is asked for from several sides, and done once. */
  let given = false;
  const give = () => {
    if (given) return;
    given = true;
    delete window.firstScreen;
    if (screen.childElementCount > 0) settle();
    // Its pieces are files, and on a busy phone they can be a moment behind it.
    const late = [...root.querySelectorAll<HTMLImageElement>('.pc img')].filter((image) => !image.complete);
    const over = () => screen.remove();
    if (late.length === 0) return over();
    void Promise.allSettled(late.map((image) => image.decode())).then(over);
    setTimeout(over, LATE_MS);
  };
  /** The app has drawn itself, under this. From now on a press goes to it. */
  const stands = () => {
    watch.disconnect();
    leave();
    removeEventListener('click', onPress, true);
    if (pressed) requestAnimationFrame(() => pressAgain(pressed!));
    if (seen === null || pressed) return give();
    // It begins with what it has, and the rest comes with its answers. All that is on the page as it was left already, so
    // that stays until the app has got as far (keep.ts says when), or until somebody wants something of it.
    window.firstScreen = { drawn: seen, give };
    for (const kind of ['pointerdown', 'keydown', 'wheel', 'resize', 'popstate']) addEventListener(kind, give, { capture: true, once: true, passive: true });
    setTimeout(give, BEHIND_MS);
  };
  const watch = new MutationObserver(() => {
    if (root.firstElementChild) stands();
  });
  watch.observe(root, { childList: true });
  // Its script could not be fetched, or it stopped before it had drawn anything, and what nobody can touch would stand here
  // for ever. This stands in its place like the app itself, and an app that comes after all takes the place of this.
  const failed = (): Element => {
    seen = null;
    const all = withoutApp();
    root.append(all);
    // React empties its place only before it draws for the first time, and that can have been nothing.
    new MutationObserver((_, after) => {
      after.disconnect();
      all.remove();
    }).observe(root, { childList: true });
    return all.querySelector('.report')!;
  };
  const stopped = (event: Event, error: unknown, at?: string) => {
    // The app can listen for it already (keepWhatBreaks), and would tell it once more, as something stands now.
    event.stopImmediatePropagation();
    const report = failed();
    void keepError(error, at).then((code) => {
      if (code) report.textContent = codeWords(code);
    });
  };
  addEventListener('error', (event) => {
    const { target, error, filename, lineno, colno } = event;
    if (root.firstElementChild) return;
    if (target === window) stopped(event, error, `${filename}:${lineno}:${colno}`);
    else if (target instanceof HTMLScriptElement && target.src.includes('/_expo/')) failed().remove(); // nothing broke
  }, true);
  addEventListener('unhandledrejection', (event) => {
    if (!root.firstElementChild && isFault(event.reason)) stopped(event, event.reason);
  }, true);

  show(sceneNow);
  if (scene === undefined) {
    document.addEventListener('readystatechange', () => {
      // The head of the page has asked who is here by now. The app reads the same answer, so this one takes a copy.
      window.early?.asked['/health']?.then((answer) => answer.clone().json()).then(
        ({ players }: { readonly players: readonly unknown[] }) => {
          if (root.firstElementChild === null && scene === undefined) show(() => (players.length === 0 ? firstVisit() : null));
        },
        () => undefined,
      );
    }, { once: true });
  }
}

/** Presses it now. A square is taken as with the keyboard, because the board follows a real hand from its press to its release. */
function pressAgain({ x, y, what }: Pressed) {
  const there = partAt(x, y);
  if (!there || saysOf(there) !== what) return;
  const square = there.matches('.desk') ? [...there.querySelectorAll<HTMLElement>('[data-square]')].find((one) => {
    const { left, right, top, bottom } = one.getBoundingClientRect();
    return x >= left && x < right && y >= top && y < bottom;
  }) : null;
  (square ?? there).focus({ preventScroll: true });
  if (square) square.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  else there.click();
}
