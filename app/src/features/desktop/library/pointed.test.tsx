/** The board beside the table of games and the words under it, while the games change on the server and one goes about. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import * as React from 'react';

import type { GameReview, GameRow, Job } from '@/api/types';

const VERDICT = 'Winning, then lost it. The turn came when you played 2.Nf3: your win chance went from 97% to 38%.';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const MOVES = [['e2e4', 'e4'], ['e7e5', 'e5'], ['g1f3', 'Nf3'], ['b8c6', 'Nc6']].map(([uci, san], index) => ({ ply: index + 1, uci, san, win: 50, eval_cp: 30, label: 'Best', mark: null, stop: false }));

/** The games the server has, the newest first, and those of them that Stockfish has looked at. */
let games: readonly string[];
let looked: Set<string>;
/** What the job is doing that was started last. */
let job: Job | null;
let started: number;
const row = (id: string) => {
  const analysed = looked.has(id);
  return { id, players: null, opponent: `example_player_${id}`, opponent_rating: 1000, color: 'white', outcome: 'lost', how: 'resigned', opening: 'Italian Game', accuracy: analysed ? 74 : null, graph: null, ended_at: '2026-12-01T10:00:00Z', time_class: 'rapid', analysed, verdict: analysed ? VERDICT : null, board: { fen: START, orientation: 'white', last_move: null }, yours: true } as unknown as GameRow;
};
const review = (id: string) => ({ ...row(id), start_fen: START, moves: looked.has(id) ? MOVES : [], line: looked.has(id) ? [] : MOVES, moments: [], report: looked.has(id) ? { turning_ply: 3 } : null }) as unknown as GameReview;

let app: ReturnType<typeof load>;
let drawn: Drawn;
let under: HTMLElement;

/** The server takes a moment. */
const answer = <T,>(what: T) => new Promise<T>((resolve) => setTimeout(() => resolve(what), 10));

/** The app from its beginning, over such a server. */
function load() {
  jest.resetModules();
  // The document draws with the React that is here already.
  jest.doMock('react', () => React);
  const { api } = jest.requireActual<typeof import('@/api/client')>('@/api/client');
  jest.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => undefined));
  jest.spyOn(api, 'games').mockImplementation(({ yours = true, outcome, offset = 0, limit }) => {
    const found = yours && outcome !== 'won' ? games : [];
    return answer({ games: found.slice(offset, offset + limit).map(row), total: found.length } as unknown as Awaited<ReturnType<typeof api.games>>);
  });
  jest.spyOn(api, 'game').mockImplementation((id) => answer(review(id)));
  jest.spyOn(api, 'player').mockImplementation(() => answer({ site: 'chess.com', analysed_games: looked.size } as unknown as Awaited<ReturnType<typeof api.player>>));
  jest.spyOn(api, 'startJob').mockImplementation((request) => {
    started += 1;
    job = { id: `job${started}`, kind: request.kind, status: 'running', step: null, done: 0, total: 0, error: null, ready: null, game_id: 'game' in request ? request.game : null, updated_at: '2026-12-01T10:00:00Z' } as unknown as Job;
    return answer(job);
  });
  jest.spyOn(api, 'job').mockImplementation(() => answer(job!));
  const [actions, workspace, play, page, parts, data] = [
    jest.requireActual<typeof import('../drive/actions')>('../drive/actions'),
    jest.requireActual<typeof import('../store/workspace')>('../store/workspace'),
    jest.requireActual<typeof import('../store/play')>('../store/play'),
    jest.requireActual<typeof import('./Games')>('./Games'),
    jest.requireActual<typeof import('./Page')>('./Page'),
    jest.requireActual<typeof import('../drive/data')>('../drive/data'),
  ];
  /** A board on the table reads the game it is about, as in the app. */
  function Table() {
    data.useReview(workspace.useBoard());
    return null;
  }
  function App() {
    return workspace.useWorkspace().library === 'games' ? <parts.UnderPlace value={under}><div className="scroll"><page.Games /></div></parts.UnderPlace> : <Table />;
  }
  return { ...actions, ...play, workspace: workspace.workspace, App };
}

/** What is asked for in one step is here in the next. */
const later = async (ms: number) => {
  for (let step = 0; step < 4; step += 1) await React.act(async () => void (await jest.advanceTimersByTimeAsync(ms / 4)));
};
/** Stockfish is done with these. */
const done = async (...ids: readonly string[]) => {
  looked = new Set([...looked, ...ids]);
  job = { ...job!, status: 'done', ready: 1 };
  await later(2000);
};
const open = async () => {
  doing(() => app.visit('games'));
  await later(300);
};
const click = async (what: Element) => {
  doing(() => what.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await later(300);
};
const named = (words: string, place: ParentNode = document) => [...place.querySelectorAll('button')].find((one) => one.textContent?.startsWith(words))!;
/** A mouse comes to a row and rests there. */
const pointAt = async (what: Element) => {
  const event = new MouseEvent('pointermove', { bubbles: true });
  Object.defineProperties(event, { pointerType: { value: 'mouse' }, movementX: { value: 4 }, movementY: { value: 0 } });
  doing(() => what.dispatchEvent(event));
  await later(300);
};
const inTable = (at: number) => drawn.box.querySelector(`[data-row="${at}"]`)!;
const lit = () => [...drawn.box.querySelectorAll('.game.on, .row.on')].map((one) => one.querySelector('b')!.textContent);
const onBoard = () => app.workspace.get().look?.boards[0];

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // jsdom has no popovers, so a menu is always in the page here.
  Object.assign(HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 700 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
});
beforeEach(() => {
  jest.useFakeTimers();
  window.sessionStorage.clear();
  window.localStorage.clear();
  [games, looked, job, started] = [['a', 'b', 'c'], new Set(), null, 0];
  under = document.body.appendChild(document.createElement('div'));
  app = load();
  drawn = draw(<app.App />);
});
afterEach(() => {
  drawn.end();
  under.remove();
  jest.useRealTimers();
});

describe('a game that Stockfish looks at', () => {
  test('is one to go through on the way back, with its turn on the board, and is not looked at twice', async () => {
    await open();
    await pointAt(inTable(1));
    expect(under.textContent).toBe('You lost by resignationI have not looked at it yet. This is how it ended.Look at it now');
    await click(named('Look at it now', under));
    expect(app.workspace.get().library).toBeNull();
    await done('b');
    await open();
    expect(lit()).toEqual(['example_player_b']);
    expect(under.textContent).toBe('You lost by resignationWinning, then lost it. You played 2.Nf3, and your win chance went from 97% to 38%.Go through it');
    expect(onBoard()).toMatchObject({ name: 'Where it turned', line: { cursor: 3 } });
    await click(named('Go through it', under));
    expect(started).toBe(1);
    expect(app.workspace.onShow().subject).toMatchObject({ kind: 'game', id: 'b' });
  });

  test('is counted in the first sentence of the page', async () => {
    await open();
    expect(drawn.box.textContent).toContain('3 games, and I have not looked at any of them yet.');
    await click(named('Look at it now', under));
    await done('a');
    await open();
    expect(drawn.box.textContent).toContain('3 games, and I have looked at 1 of them.');
  });

  test('is known as it is now while it lies on the board of an open page, also when the list has no place for it', async () => {
    await open();
    await pointAt(inTable(2));
    await click(named('Won'));
    // There are none, so the one that lay there stays.
    expect(drawn.box.textContent).toContain('No games you won.');
    expect(onBoard()).toMatchObject({ name: 'How it ended', subject: { id: 'c' } });
    await click(named('Look for new games'));
    games = ['new', ...games];
    await done('c');
    expect(under.textContent).toContain('You played 2.Nf3');
    expect(named('Look at it now', under)).toBeUndefined();
    expect(onBoard()).toMatchObject({ name: 'Where it turned', subject: { id: 'c' }, line: { cursor: 3 } });
  });

  test('is known when other games have pushed it onto another page of the table', async () => {
    games = Array.from({ length: 60 }, (_, at) => `g${at}`);
    await open();
    await click(named('Look for new games'));
    await pointAt(inTable(8));
    await click(inTable(8).querySelector('button')!);
    expect(app.workspace.get().library).toBeNull();
    games = [...Array.from({ length: 45 }, (_, at) => `new${at}`), ...games];
    await done('g8');
    await open();
    expect(onBoard()).toMatchObject({ name: 'Where it turned', subject: { id: 'g8' } });
    expect(under.textContent).toContain('You played 2.Nf3');
    expect(lit()).toEqual([]);
  });
});

test('a game that was pointed at before is shown again after one against Stockfish', async () => {
  doing(() => app.startGame(app.gameFrom('mine', { color: 'white', level: 3 })));
  for (const uci of ['e2e4', 'e7e5']) doing(() => app.playOnBoard(uci));
  doing(() => app.workspace.change((board) => app.resign(board)));
  await open();
  await pointAt(inTable(1));
  expect(lit()).toEqual(['example_player_b']);
  const here = drawn.box.querySelector('[aria-label="Against Stockfish"] .row')!;
  await pointAt(here);
  expect(under.textContent).toContain('You lost to Stockfish');
  expect(lit()).toEqual(['Lost to Stockfish, step 3']);
  await pointAt(inTable(1));
  expect(lit()).toEqual(['example_player_b']);
  expect(under.textContent).toContain('You lost by resignation');
  expect(onBoard()).toMatchObject({ subject: { kind: 'game', id: 'b' } });
});
