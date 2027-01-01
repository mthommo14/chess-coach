/** The first screen as the build makes it, opened in a browser of its own with no app in it: what is seen before that is there. */
/// <reference types="node" />
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { JSDOM } from 'jsdom';

import { holdOf, planAlone, planOf, tallOf, UNMOVED, type Lying, type Moved, type Plan, type Rect } from '../geometry';
import { CODES } from './art';
import { seenIn, sumOf, type BoardNote, type Note, type Picture } from './note';

const app = join(__dirname, '../../../..');
/** The script of the app, by which one version of it is known from the next. */
const VERSION = '/_expo/index-a.js';
let html = '';

beforeAll(() => {
  const folder = mkdtempSync(join(tmpdir(), 'first-screen-'));
  mkdirSync(join(folder, '_expo'));
  writeFileSync(join(folder, '_expo/a.css'), '.app { color: red; }');
  writeFileSync(
    join(folder, 'index.html'),
    readFileSync(join(app, 'public/index.html'), 'utf8').replace('</head>', `<link rel="preload" href="${VERSION}" as="script"><link rel="preload" href="/_expo/a.css" as="style">\n<link rel="stylesheet" href="/_expo/a.css"></head>`),
  );
  html = execFileSync(process.execPath, [join(app, 'dev/first-screen.js'), folder], { encoding: 'utf8', maxBuffer: 1e7 });
  rmSync(folder, { recursive: true });
}, 60_000);

// ---------- a browser ----------

const THREAD = 't_1';
const KEPT = '{"boards":[]}';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const board = (change: Partial<BoardNote> = {}): BoardNote => ({ fen: START, turned: false, last: null, check: null, ...change });
const note = (change: Partial<Note> = {}): Note => ({ path: '/', thread: THREAD, sum: sumOf(KEPT), color: 'teal', table: true, view: null, lying: { page: null, names: true, two: null }, board: board(), beside: null, picture: null, ...change });

const ofPlayer = (written: unknown, more: Record<string, string> = {}) => ({
  'chess-coach.threads.v2': JSON.stringify({ version: 2, order: [THREAD], active: THREAD }),
  [`chess-coach.thread.v2:${THREAD}`]: KEPT,
  'chess-coach.first-screen.v1': typeof written === 'string' ? written : JSON.stringify(written),
  ...more,
});

interface Opened {
  readonly kept?: Record<string, string>;
  readonly path?: string;
  readonly size?: readonly [number, number];
  readonly hosted?: boolean;
  /** Who is here, when the server is asked. */
  readonly players?: readonly unknown[];
}

const answer = (players: readonly unknown[]): object => ({ json: async () => ({ players }), clone: () => answer(players) });

/** What is closed again after each test, with everything that it still waits for. */
const opened: JSDOM['window'][] = [];
afterEach(() => opened.splice(0).forEach((window) => window.close()));

function open({ kept = {}, path = '/', size = [1440, 900], hosted = false, players }: Opened) {
  const { window } = new JSDOM(hosted ? html.replace('<html ', '<html data-hosted="yes" ') : html, {
    url: `http://localhost${path}`,
    runScripts: 'dangerously',
    // It has frames, as the page of every browser does.
    pretendToBeVisual: true,
    beforeParse(page) {
      for (const [key, value] of Object.entries(kept)) page.localStorage.setItem(key, value);
      Object.assign(page, {
        innerWidth: size[0],
        innerHeight: size[1],
        visualViewport: null,
        matchMedia: () => ({ matches: false }),
        fetch: () => (players ? Promise.resolve(answer(players)) : new Promise(() => undefined)),
      });
      Object.defineProperty(page.Element.prototype, 'clientWidth', { get: () => page.innerWidth });
    },
  });
  opened.push(window);
  const { document } = window;
  const screen = document.getElementById('first-screen');
  const all = <T extends Element = HTMLElement>(what: string) => [...(screen?.querySelectorAll<T>(what) ?? [])];
  return {
    window,
    document,
    screen,
    all,
    /** The window gets another size, as when a phone is turned. */
    resize([innerWidth, innerHeight]: readonly [number, number]) {
      Object.assign(window, { innerWidth, innerHeight });
      window.dispatchEvent(new window.Event('resize'));
    },
    /** The frame there is, by its first words: the app says how it is held, and the others say something. */
    app: () => screen?.querySelector<HTMLElement>('.app') ?? null,
    thing: (name: string) => screen?.querySelector<HTMLElement>(`[data-thing="${name}"]`) ?? null,
    /** The pieces on a board, as "wK e1". */
    pieces: (on = '[data-thing="board"]') => all(`${on} .pc`).map((one) => `${/([wb].)\.svg/.exec(one.querySelector('img')!.src)?.[1]} ${one.dataset.at}`).sort(),
  };
}

const placeOf = (node: HTMLElement | null): Rect | null => {
  if (!node) return null;
  const [x, y] = /^translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(1\)$/.exec(node.style.transform)!.slice(1).map(Number) as [number, number];
  return { x, y, w: parseFloat(node.style.width), h: parseFloat(node.style.height) };
};

/** Everything lies where geometry.ts has it for this window, and what that has not is not there. */
function expectLaid(page: ReturnType<typeof open>, { things, size }: Plan) {
  for (const name of ['board', 'beside'] as const) {
    const [node, place] = [page.thing(name), things[name]];
    expect([name, node !== null]).toEqual([name, place !== null && !place.away]);
    if (!node || !place) continue;
    expect(node.style.transform).toBe(`translate(${place.x}px, ${place.y}px) scale(1)`);
    expect(node.querySelector<HTMLElement>('.board-wrap')!.style.width).toBe(`${size}px`);
    for (const piece of node.querySelectorAll<HTMLElement>('.pc')) {
      const [col, row] = piece.dataset.at!.split(' ').map(Number) as [number, number];
      expect(piece.style.transform).toBe(`translate(${(col * size) / 8}px, ${(row * size) / 8}px)`);
    }
  }
  for (const name of ['talk', 'score', 'list', 'leaf', 'tongueTalk', 'tongueScore'] as const) {
    const place = things[name];
    // In a window lower than any phone nothing is left for the talk, and less than nothing is no height.
    expect([name, placeOf(page.thing(name))]).toEqual([name, place && !place.away ? { x: place.x, y: place.y, w: place.w, h: place.h < 0 ? NaN : place.h } : null]);
  }
}

const SIZES = [280, 320, 360, 390, 430, 560, 699, 700, 768, 820, 844, 932, 960, 1024, 1100, 1101, 1280, 1366, 1440, 1536, 1699, 1700, 1920, 2560, 3440].flatMap((width) =>
  [320, 360, 390, 430, 480, 481, 600, 667, 720, 800, 844, 900, 1080, 1366, 1440].map((height) => [width, height] as const),
);

/** A very low window is laid out higher than it is. */
const frameOf = ([width, height]: readonly [number, number]) => ({ width, height: tallOf({ width, height }) });

// ---------- what is seen ----------

describe('the table of a player', () => {
  const MOVED: readonly Moved[] = [
    UNMOVED,
    { talk: { open: true, side: 'l', w: 420 }, score: { open: false, side: 'r', w: null, h: null }, list: { open: true, w: 300 }, first: 'score', newest: 'list' },
    { talk: { open: false, side: 'r', w: null }, score: { open: true, side: 'r', w: 260, h: 300 }, list: { open: false, w: null }, first: 'talk', newest: 'score' },
  ];

  test('lies as geometry.ts has it in windows of every size, with what a hand has moved', () => {
    // Opening a page takes much longer than drawing it anew. So there is one for each way the table was left, with names and
    // without, and its window is pulled from one size to the next. They open in the widest, where all of that is seen.
    const sizes = SIZES.toReversed();
    const pages = Array.from({ length: 2 * MOVED.length }, (_, at) => {
      const [moved, names] = [MOVED[at % MOVED.length]!, at % 2 === 0];
      return { moved, names, page: open({ size: sizes[at], kept: ofPlayer(note({ lying: { page: null, names, two: null } }), { 'chess-coach.table.v1': JSON.stringify(moved) }) }) };
    });
    sizes.forEach((size, at) => {
      const { moved, names, page } = pages[at % pages.length]!;
      const frame = frameOf(size);
      page.resize(size);
      expect(page.app()!.dataset.hold).toBe(holdOf(frame));
      expectLaid(page, planOf({ ...frame, safe: { top: 0, right: 0, bottom: 0, left: 0 } }, { names }, moved));
    });
  });

  test('has a second board, or a page with its board, only where the window is of the kind that they lay in', () => {
    const [two, large, leaf]: readonly Lying[] = [{ page: null, names: true, two: 'r' }, { page: 'large', names: false, two: null }, { page: 'board', names: false, two: null }];
    const seen = (change: Partial<Note>, lying: Lying, size: readonly [number, number]) => {
      const page = open({ size, path: change.path, kept: ofPlayer(note(change)) });
      const table = holdOf({ width: size[0], height: size[1] }) === 'table';
      if (table === (change.table ?? true)) expectLaid(page, planOf({ width: size[0], height: size[1] }, lying));
      else expect(page.app()).toBeNull();
      return page;
    };
    for (const size of [[1440, 900], [1100, 800], [390, 844], [844, 390]] as const) {
      const pair = seen({ lying: two as Note['lying'], beside: board({ fen: AFTER_E4, last: ['e2', 'e4'], turned: true }) }, two!, size);
      if (size[0] > 1000) expect(pair.pieces('[data-thing="beside"]')).toContain('wP 3 3');
      seen({ path: '/play', view: 'play', lying: large as Note['lying'], table: false }, large!, size);
      const games = seen({ path: '/games/g1', view: 'games', lying: leaf as Note['lying'] }, leaf!, size);
      if (size[0] > 1000) expect(games.app()!.dataset.page).toBe('games');
    }
  });

  test('is laid anew when the phone is turned before the app is there', () => {
    const page = open({ size: [390, 844], kept: ofPlayer(note({ table: false })) });
    expectLaid(page, planOf({ width: 390, height: 844 }, { names: true }));
    page.resize([844, 390]);
    expect(page.app()!.dataset.hold).toBe('side');
    expectLaid(page, planOf({ width: 844, height: 390 }, { names: true }));
  });

  test('has the position, the side, the last move, the wood and the pieces that the player left it with', () => {
    const white = open({ kept: ofPlayer(note({ board: board({ fen: AFTER_E4, last: ['e2', 'e4'] }) })) });
    expect(white.pieces()).toHaveLength(32);
    expect(white.pieces()).toEqual(expect.arrayContaining(['wP 4 4', 'wK 4 7', 'bK 4 0']));
    expect(white.all('.sq').map((one) => [one.classList[1], one.dataset.at])).toEqual([['last', '4 6'], ['last', '4 4']]);
    expect(white.all('.files > i').map((one) => one.textContent).join('')).toBe('abcdefgh');

    const black = open({ kept: ofPlayer(note({ board: board({ fen: AFTER_E4, last: ['d8', 'h4'], check: 'e1', turned: true }) }), { 'chess-coach.desktop-appearance.v1': '{"pieces":"celtic"}' }) });
    expect(black.pieces()).toEqual(expect.arrayContaining(['wP 3 3', 'wK 3 0', 'bK 3 7']));
    expect(black.all('.sq').map((one) => [one.classList[1], one.dataset.at])).toEqual([['last', '4 7'], ['last', '0 3'], ['check', '3 0']]);
    expect(black.all('.ranks > i').map((one) => one.textContent).join('')).toBe('12345678');

    expect(new Set(black.all<HTMLImageElement>('img').map(({ src }) => src.split('/')[4]))).toEqual(new Set(['celtic']));
    expect([black.thing('board')!.dataset.thread, black.document.documentElement.dataset.thread]).toEqual(['teal', 'teal']);
  });

  test('has the bar of the chances where the app has it, and where the engine is off only its switch', () => {
    const seen = (size: readonly [number, number], turned: boolean, look = '{}') => {
      const page = open({ size, kept: ofPlayer(note({ table: size[0] > 1000, board: board({ turned }) }), { 'chess-coach.desktop-appearance.v1': look }) });
      return [page.all('.on-stage')[0]!.dataset.bar, page.all('.shares').map((one) => [one.dataset.near, one.classList.contains('across')]), page.all('.engine').map((one) => one.getAttribute('aria-checked'))];
    };
    expect(seen([1440, 900], false)).toEqual(['side', [['white', false]], ['true']]);
    expect(seen([1440, 900], true)).toEqual(['side', [['black', false]], ['true']]);
    expect(seen([390, 844], false)).toEqual(['front', [['white', true]], ['true']]);
    expect(seen([390, 844], false, '{"engine":false}')).toEqual(['front', [], ['false']]);
  });

  test('has its pieces at once when they are kept here, and otherwise all of them together when they have come', () => {
    const chosen = (set: string) => ({ 'chess-coach.desktop-appearance.v1': JSON.stringify({ pieces: set }) });
    const drawn = Object.fromEntries(CODES.map((code) => [code, `<svg><title>${code}</title></svg>`]));
    const art = (change: object = {}) => ({ 'chess-coach.pieces.v1': JSON.stringify({ set: 'celtic', version: VERSION, drawn, ...change }) });
    const sources = (more: Record<string, string>) => {
      const page = open({ kept: ofPlayer(note(), more) });
      return { waits: page.screen!.hasAttribute('data-waits'), all: new Set(page.all<HTMLImageElement>('.pc img').map(({ src }) => src)) };
    };
    const here = sources({ ...chosen('celtic'), ...art() });
    expect(here.waits).toBe(false);
    expect(here.all).toEqual(new Set(CODES.map((code) => `data:image/svg+xml,${encodeURIComponent(drawn[code]!)}`)));
    const files = new Set(CODES.map((code) => `http://localhost/pieces/celtic/${code}.svg`));
    for (const other of [{}, art({ set: 'flat' }), art({ drawn: { ...drawn, wK: 7 } }), { 'chess-coach.pieces.v1': '{' }] as Record<string, string>[]) {
      expect(sources({ ...chosen('celtic'), ...other })).toEqual({ waits: true, all: files });
    }
    // The classic ones are in no file. Without their drawings the board stands there alone.
    expect(sources({ ...chosen('classic'), ...art({ set: 'classic' }) }).all.size).toBe(12);
    expect(sources(chosen('classic'))).toEqual({ waits: false, all: new Set() });

    const page = open({ kept: ofPlayer(note(), chosen('celtic')) });
    const images = page.all<HTMLImageElement>('.pc img');
    images.forEach((image, at) => {
      expect(page.screen!.hasAttribute('data-waits')).toBe(true);
      Object.defineProperty(image, 'complete', { value: true });
      image.dispatchEvent(new page.window.Event(at === 3 ? 'error' : 'load'));
    });
    expect(page.screen!.hasAttribute('data-waits')).toBe(false);
  });

  test('says nothing: no word, no name and no number stands on it, and nobody can reach it', () => {
    const page = open({ kept: ofPlayer(note()) });
    page.all('.ranks, .files').forEach((one) => one.remove());
    expect(page.screen!.textContent!.trim()).toBe('');
    expect([page.screen!.hasAttribute('inert'), page.screen!.getAttribute('aria-hidden')]).toEqual([true, 'true']);
  });
});

test('what was kept and is not as it should be leaves the bare table', () => {
  const good = JSON.stringify(note());
  const broken = [
    '', 'null', '7', '[]', '{}', '{"path":"/"', good.slice(0, -9), good.replace('"teal"', '"red"'), good.replace(START, 'not a position'), good.replace(START, '<img src=x>'),
    good.replace('"two":null', '"two":"r"'), good.replace('"page":null', '"page":"board"'), good.replace('"turned":false', '"turned":"no"'), good.replace('"board":{', '"board":[{').replace('"beside"', '],"beside"'),
  ];
  for (const text of broken) {
    const page = open({ kept: ofPlayer(text) });
    expect([text, page.screen!.children.length]).toEqual([text, 0]);
    page.window.close();
  }
  // One thing alone that is wrong falls away alone, and nothing is fetched from anywhere else.
  const odd = open({ kept: ofPlayer(JSON.stringify(note()).replace('"last":null', '"last":["e2","z9"]'), { 'chess-coach.table.v1': '{"talk":"wide"', 'chess-coach.desktop-appearance.v1': '[' }) });
  expectLaid(odd, planOf({ width: 1440, height: 900 }, { names: true }));
  expect(odd.all('.sq')).toEqual([]);
  expect(odd.all<HTMLImageElement>('img').every(({ src }) => src.startsWith('http://localhost/pieces/chessnut/'))).toBe(true);
});

test('what is about something else than the app will show leaves the bare table', () => {
  const empty = (opened: Opened) => expect(open(opened).screen!.children).toHaveLength(0);
  empty({ kept: ofPlayer(note(), { [`chess-coach.thread.v2:${THREAD}`]: '{"boards":[1]}' }) });
  empty({ kept: ofPlayer(note({ thread: 't_2' })) });
  empty({ kept: ofPlayer(note()), path: '/thread/t_2' });
  empty({ kept: ofPlayer(note({ path: '/thread/t_1' })), path: '/thread/t_2' });
  // Another player is here, of whom something is kept too.
  empty({ kept: ofPlayer(note(), { 'chess-coach.player.v1': 'p2', 'chess-coach.threads.v2@p2': '{}' }) });
  // The bare address goes on where it was.
  expect(open({ kept: ofPlayer(note({ path: `/thread/${THREAD}` })) }).thing('board')).not.toBeNull();
  expect(open({ kept: ofPlayer(note({ path: `/thread/${THREAD}` })), path: `/thread/${THREAD}` }).thing('board')).not.toBeNull();
});

describe('the page as it was seen last', () => {
  const day = new Date().toDateString();
  const drawn = JSON.stringify([['/pieces/celtic/wK.svg'], ['div', { class: 'app' }, ['div', { class: 'rail' }, 'Sicilian'], ['section', { class: 'sheet talk' }, 'You played well.'], ['img', { src: 0 }]]]);
  /** What the app writes down when it is seen in such a window, with this kept in the browser. */
  const seen = (kept: Record<string, string>, [width, height]: readonly [number, number] = [1440, 900]) => {
    const { document, localStorage } = open({ kept }).window;
    Object.assign(globalThis, { document, localStorage });
    try {
      return seenIn(THREAD, { width, height, safe: { top: 0, right: 0, bottom: 0, left: 0 } })!;
    } finally {
      Object.assign(globalThis, { document: undefined, localStorage: undefined });
    }
  };
  const withPicture = (change: Partial<Picture> = {}, more: Record<string, string> = {}) =>
    ofPlayer(note({ picture: { of: seen(ofPlayer(null, more)), day, drawn, ...change } }), more);

  test('is there again, word for word, where the app will begin with just that', () => {
    const page = open({ kept: withPicture() });
    expect(page.app()!.textContent).toBe('SicilianYou played well.');
    expect(page.document.documentElement.dataset.thread).toBe('teal');
    const dark = { 'chess-coach.desktop-appearance.v1': '{"theme":"dark"}' };
    expect(open({ kept: withPicture({}, dark) }).app()!.textContent).toContain('Sicilian');
  });

  test('is not there for another window, another version, or when anything was changed since: then the bare table is', () => {
    const bare = (opened: Opened) => {
      const page = open(opened);
      expect(page.app()!.textContent).not.toContain('Sicilian');
      expect(page.pieces()).toHaveLength(32);
    };
    bare({ kept: withPicture(), size: [1440, 899] });
    bare({ kept: withPicture({ of: seen(ofPlayer(null)).replace('index-a', 'index-b') }) });
    bare({ kept: { ...withPicture(), 'chess-coach.table.v1': '{"names":true}' } });
    bare({ kept: { ...withPicture(), 'chess-coach.desktop-appearance.v1': '{"pieces":"flat"}' } });
    bare({ kept: { ...withPicture(), 'chess-coach.threads.v2': JSON.stringify({ version: 2, order: [THREAD, 't_2'], active: THREAD }) } });
    for (const broken of ['', '[]', '[[],["script",{},"alert(1)"]]', drawn.slice(0, -1), drawn.replace('/pieces/celtic/wK.svg', 'https://example.com/x.svg')]) bare({ kept: withPicture({ drawn: broken }) });
    const page = open({ kept: withPicture() });
    page.resize([1300, 900]);
    expect(page.app()!.textContent).not.toContain('Sicilian');
  });

  test('says nothing of a day on another one', () => {
    expect(open({ kept: withPicture({ day: 'Mon Jan 01 2024' }) }).app()!.textContent).toBe('Sicilian');
  });

  test('stays over the app until that says it has got as far, or somebody wants something of it', async () => {
    const stood = async (change: Partial<Picture> = {}) => {
      const page = open({ kept: withPicture(change) });
      page.document.getElementById('root')!.append(page.document.createElement('main'));
      await Promise.resolve();
      return { page, stays: () => page.document.getElementById('first-screen') !== null };
    };
    const waits = await stood();
    expect([waits.stays(), waits.page.window.firstScreen!.drawn]).toEqual([true, drawn]);
    waits.page.window.firstScreen!.give();
    expect([waits.stays(), waits.page.window.firstScreen]).toEqual([false, undefined]);
    for (const kind of ['pointerdown', 'keydown', 'wheel', 'resize', 'popstate']) {
      const { page, stays } = await stood();
      page.window.dispatchEvent(new page.window.Event(kind));
      expect([kind, stays()]).toEqual([kind, false]);
    }
    // One that is not whole has nothing that the app has not.
    expect((await stood({ day: 'Mon Jan 01 2024' })).stays()).toBe(false);
  });
});

test('a page of the library is its sheet, and a board on it has no pieces yet', () => {
  const page = open({ kept: ofPlayer(note()), path: '/puzzles' });
  expectLaid(page, planOf({ width: 1440, height: 900 }, { page: 'board' }));
  expect(page.pieces()).toEqual([]);
  expect(page.document.documentElement.dataset.thread).toBe('teal');
  // With another thread on show the board would have another color, and nobody can say which.
  expect(open({ kept: ofPlayer(note({ thread: 't_2' })), path: '/puzzles' }).screen!.children).toHaveLength(0);
  const phone = open({ kept: ofPlayer(note()), path: '/puzzles', size: [390, 844] });
  expectLaid(phone, planOf({ width: 390, height: 844 }, { page: 'none' }));
  expect(open({ kept: ofPlayer(note()), path: '/nowhere' }).screen!.children).toHaveLength(0);
});

describe('before anybody is known', () => {
  const later = () => new Promise((done) => setTimeout(done, 10));

  test('the server says whether it is a first visit, and until then there is only the table', async () => {
    const waits = open({});
    await later();
    expect(waits.screen!.children).toHaveLength(0);
    for (const size of SIZES.filter((_, at) => at % 29 === 0)) {
      const page = open({ size, players: [] });
      await later();
      expect(page.app()!.textContent).toContain('I have never played');
      expectLaid(page, planAlone(frameOf(size)));
    }
    // The server knows them, and this browser has nothing yet by which their board could be drawn as it will be.
    const known = open({ players: [{ id: 'me' }] });
    await later();
    expect(known.screen!.children).toHaveLength(0);
  });

  test('somebody new on this computer has their own first visit at once', () => {
    expect(open({ path: '/?player=new', kept: ofPlayer(note()) }).app()!.textContent).toContain('I have never played');
  });

  test('who was here without a word is greeted again, and who has made a move or begun to write is not', async () => {
    const line = { start: START, moves: [], cursor: 0 };
    const begun = (board: object, draft = '') => ({
      'chess-coach.threads.v2@new': JSON.stringify({ version: 2, order: [THREAD], active: THREAD }),
      [`chess-coach.thread.v2@new:${THREAD}`]: JSON.stringify({ id: THREAD, draft, boards: [{ line, orientation: 'white', ...board }] }),
    });
    const seen = async (kept: Record<string, string>) => {
      const page = open({ kept, players: [] });
      await later();
      return page.app()?.textContent?.includes('I have never played') ?? false;
    };
    expect(await seen(begun({}))).toBe(true);
    expect(await seen({ ...begun({}), 'chess-coach.threads.v2@new': '{"active":' })).toBe(true);
    expect(await seen(begun({ line: { ...line, moves: [{ uci: 'e2e4' }], cursor: 1 } }))).toBe(false);
    expect(await seen(begun({ line: { ...line, start: '8/8/8/8/8/8/4P3/8 w - - 0 1' } }))).toBe(false);
    expect(await seen(begun({ orientation: 'black' }))).toBe(false);
    expect(await seen(begun({}, 'Who are you?'))).toBe(false);
  });

  test('who is signed out sees the way in, and nothing of whoever was here', () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    const gone = open({ hosted: true, kept: ofPlayer(note(), { 'chess-coach.session.v1': new Date(Date.now() - 60_000).toISOString() }) });
    expect(gone.app()!.textContent).toContain('A chess coach you can talk to.');
    expect(gone.document.documentElement.dataset.thread).toBe('blue');
    expectLaid(gone, planAlone({ width: 1440, height: 900 }));
    expect(gone.pieces().length).toBeGreaterThan(20);
    expect(open({ hosted: true }).app()!.textContent).toContain('A chess coach you can talk to.');
    expect(open({ hosted: true, kept: ofPlayer(note(), { 'chess-coach.session.v1': soon }) }).thing('score')).not.toBeNull();
  });

  test('who waits for a code, or was here before, sees the board and no words that are not for them', () => {
    const now = Date.now();
    const who = (state: string, ends: number) => ({ 'chess-coach.who.v1': JSON.stringify({ email: 'alex@example.com', ends, state }) });
    const pending = { 'chess-coach.code.v1': JSON.stringify({ email: 'alex@example.com', ask: 'a1', sentAt: now, againAt: now, expiresAt: now + 60_000, blockedUntil: null, left: false }) };
    for (const kept of [pending, who('in', now - 1000), who('out', now + 60_000)]) {
      const page = open({ hosted: true, kept });
      expect(page.app()!.querySelector('.hello')!.textContent).toBe('');
      expect(page.pieces().length).toBeGreaterThan(20);
    }
    // Who is in and has not begun yet sees the first visit.
    expect(open({ hosted: true, kept: who('new', now + 60_000) }).app()!.textContent).toContain('I have never played');
  });
});

describe('when the app stands', () => {
  const stand = async (page: ReturnType<typeof open>, inside: string) => {
    page.document.getElementById('root')!.innerHTML = inside;
    await new Promise((done) => page.window.setTimeout(done, 40));
  };
  /** Nothing has a size where nothing is laid out, so everything is everywhere, and what is named here lies on top. */
  const everywhere = ({ window, document, screen }: ReturnType<typeof open>, onTop: string) => {
    window.Element.prototype.getBoundingClientRect = () => ({ left: 0, right: 100, top: 0, bottom: 100 }) as DOMRect;
    // A browser passes by what is inert.
    document.elementFromPoint = () => (screen!.isConnected && !screen!.hasAttribute('inert') ? screen!.querySelector(onTop) : document.querySelector('#root [data-top], #root button, #root .desk > *'));
    window.requestAnimationFrame = (run) => window.setTimeout(run, 0) as unknown as number;
  };

  test('the first screen is gone in the same moment, and nothing of it listens any more', async () => {
    const page = open({ kept: ofPlayer(note()) });
    page.document.getElementById('root')!.append(page.document.createElement('main'));
    await Promise.resolve();
    expect(page.document.getElementById('first-screen')).toBeNull();
    page.window.dispatchEvent(new page.window.Event('resize'));
  });

  test('what was pressed before is pressed in the app, when that has the same thing there', async () => {
    const pressed = async (what: string, inside: string) => {
      const page = open({ path: '/?player=new' });
      everywhere(page, what);
      const heard: string[] = [];
      for (const kind of ['click', 'keydown']) page.document.getElementById('root')!.addEventListener(kind, ({ type, target }) => heard.push(`${type} ${(target as HTMLElement).dataset.square ?? (target as HTMLElement).textContent}`));
      page.document.body.dispatchEvent(new page.window.MouseEvent('click', { clientX: 5, clientY: 5, bubbles: true }));
      expect(page.screen!.hasAttribute('inert')).toBe(true);
      await stand(page, inside);
      return heard;
    };
    const opt = '<button>I know the rulesAnd I want to get better2</button>';
    expect(await pressed('.opt:nth-child(2)', opt)).toEqual(['click I know the rulesAnd I want to get better2']);
    expect(await pressed('.opt:nth-child(2) *', opt)).toEqual(['click I know the rulesAnd I want to get better2']);
    expect(await pressed('.opt:nth-child(2)', '<button>Something else</button>')).toEqual([]);
    // Something else lies over it there, as the bar of a phone does over the end of the talk.
    expect(await pressed('.opt:nth-child(2)', `<nav data-top><button>Menu</button></nav>${opt}`)).toEqual([]);
    expect(await pressed('.desk', '<div class="desk"><i data-square="e2" tabindex="-1"></i></div>')).toEqual(['keydown e2']);
  });

});

describe('when the app does not come', () => {
  /** The script of the app, or another one, could not be fetched. */
  const notFetched = (src: string) => ({ document, window }: ReturnType<typeof open>) => {
    const script = document.body.appendChild(Object.assign(document.createElement('script'), { src }));
    script.dispatchEvent(new window.Event('error'));
  };
  const threw = ({ window }: ReturnType<typeof open>) => window.dispatchEvent(new window.ErrorEvent('error', { message: 'made up' }));
  const rootOf = ({ document }: ReturnType<typeof open>) => document.getElementById('root')!;

  test.each([['could not be fetched', notFetched(VERSION)], ['stopped before it had drawn itself', threw]])('because its script %s, there is one sentence and a way on in place of what nobody can touch', async (_, fails) => {
    const seen = open({ kept: ofPlayer(note()) });
    expect(seen.app()).not.toBeNull();
    for (const page of [seen, open({}), open({ hosted: true })]) {
      fails(page);
      await Promise.resolve();
      const { document } = page;
      expect(document.getElementById('first-screen')).toBeNull();
      expect(rootOf(page).closest('[inert], [aria-hidden]')).toBeNull();
      expect(rootOf(page).querySelector('[role="alert"] > h1')!.textContent).toBe('ChessBrain could not be loaded.');
      expect([...rootOf(page).querySelectorAll('button')].map(({ type, textContent }) => [type, textContent])).toEqual([['button', 'Load it again']]);
      // It is said once, and stays when the window gets another size.
      fails(page);
      page.resize([390, 844]);
      expect(rootOf(page).children).toHaveLength(1);
      expect(document.querySelector('.app')).toBeNull();
    }
  });

  test('what stopped it is told to the server, and its code is there to send', async () => {
    const page = open({});
    const asked = jest.fn(async () => ({ json: async () => ({ code: '7KQ2MX' }) }));
    Object.assign(page.window, { fetch: asked });
    const error = Object.assign(new page.window.SyntaxError('of something private'), { stack: 'SyntaxError: of something private' });
    page.window.dispatchEvent(new page.window.ErrorEvent('error', { error, filename: `https://chess.example${VERSION}`, lineno: 1, colno: 345 }));
    await new Promise((done) => setTimeout(done));
    expect(rootOf(page).querySelector('.report')!.textContent).toBe('If you report this, send the code 7KQ2MX.');
    const [[path, { body }]] = asked.mock.calls as unknown as [[string, { readonly body: string }]];
    expect(path).toBe('/api/errors');
    expect(JSON.parse(body)).toEqual({ kind: 'SyntaxError', page: '', build: null, at: [`${VERSION.split('/').pop()}:1:345`] });
  });

  /** A promise that nobody waited for broke, at a place in the script of the app or somewhere else. */
  const rejected = ({ window }: ReturnType<typeof open>, name = 'TypeError', script = VERSION) => {
    const reason = Object.assign(new window.TypeError('of something private'), { name, stack: `${name}: of something private\n    at f (https://chess.example${script}:1:345)` });
    window.dispatchEvent(Object.assign(new window.Event('unhandledrejection'), { reason }));
  };

  test('a promise that broke before anything was drawn is said and told like that too, and only once', async () => {
    const page = open({ kept: ofPlayer(note()) });
    const asked = jest.fn(async () => ({ json: async () => ({ code: '7KQ2MX' }) }));
    const app = jest.fn();
    Object.assign(page.window, { fetch: asked });
    // The app listens for the same, and tells what breaks once something stands.
    page.window.addEventListener('unhandledrejection', app);
    rejected(page);
    await new Promise((done) => setTimeout(done));
    expect(page.document.getElementById('first-screen')).toBeNull();
    expect(rootOf(page).querySelector('[role="alert"] > h1')!.textContent).toBe('ChessBrain could not be loaded.');
    expect(rootOf(page).querySelector('.report')!.textContent).toBe('If you report this, send the code 7KQ2MX.');
    // The head of the page asks for what the app will want, too.
    const reports = (asked.mock.calls as unknown as [string, { readonly body: string }][]).filter(([path]) => path === '/api/errors');
    expect(reports.map(([, { body }]) => JSON.parse(body))).toEqual([{ kind: 'TypeError', page: '', build: null, at: [`${VERSION.split('/').pop()}:1:345`] }]);
    expect(app).not.toHaveBeenCalled();
  });

  test('an app that comes after all takes the place of what was said', async () => {
    const page = open({});
    rejected(page);
    expect(rootOf(page).querySelector('[role="alert"]')).not.toBeNull();
    // It had begun with nothing, so it does not empty its place first.
    rootOf(page).append(page.document.createElement('main'));
    await Promise.resolve();
    expect(rootOf(page).innerHTML).toBe('<main></main>');
  });

  test('a promise that the server refused, that was given up, or that is not of the app says nothing', async () => {
    const page = open({ kept: ofPlayer(note()) });
    rejected(page, 'ApiError');
    rejected(page, 'AbortError');
    rejected(page, 'TypeError', '/other.js');
    await Promise.resolve();
    expect([rootOf(page).children.length, page.app() !== null]).toEqual([0, true]);
  });

  test('nothing is said of a script that is not the app, or once that stands', async () => {
    const page = open({ kept: ofPlayer(note()) });
    notFetched('/other.js')(page);
    await Promise.resolve();
    expect([rootOf(page).children.length, page.app() !== null]).toEqual([0, true]);
    rootOf(page).append(page.document.createElement('main'));
    await Promise.resolve();
    threw(page);
    rejected(page);
    expect(rootOf(page).innerHTML).toBe('<main></main>');
  });
});

test('every style is inside the page, and nothing on the first screen has a name that the app looks for', () => {
  const { document } = new JSDOM(html).window;
  expect(document.querySelectorAll('link[rel="stylesheet"], link[as="style"]')).toHaveLength(0);
  expect([...document.querySelectorAll('style')].some(({ textContent }) => textContent!.includes('.app { color: red; }'))).toBe(true);
  for (const { content } of document.querySelectorAll('template')) expect(content.querySelectorAll('[id], [role], .sr-only, .grid, [popover]')).toHaveLength(0);
});
