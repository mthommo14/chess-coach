/** The page of puzzles with its board beside it: what the button under the board opens is what the board shows. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import type { BrilliantPage, PuzzleStart } from '@/api/types';

import { visit } from '../drive/actions';
import { provide } from '../resource';
import { workspace } from '../store/workspace';
import { UnderPlace } from './Page';
import { Puzzles } from './Puzzles';

/** `rank` is where the white king stands. */
const start = (id: string, rank: string): PuzzleStart => ({ puzzle_id: id, fen: `4k3/8/8/8/8/8/4P3/${rank} w - - 0 1`, orientation: 'white', rating: 1200, last_move: null });
const [EASY, HARD, FIRST, SECOND] = [start('easy', '1K6'), start('hard', '2K5'), start('first', '3K4'), start('second', '5K2')];

const missed = (first: PuzzleStart, count: number) => ({ found: { count: 0, moves: [] }, missed: { count, moves: [] }, to_solve: { count, first } });
const page = (set: Partial<BrilliantPage> = {}) =>
  ({
    rule: [], level: 'beginner', today: null, tried: 0, solved_first_try: 0, mine: { ...missed(FIRST, 0), to_solve: { count: 0, first: null } },
    kinds: [{ kind: 'queen', title: 'Queen sacrifice', meaning: 'The queen is given up.', count: 9 }],
    levels: (['beginner', 'strong', 'master'] as const).map((level) => ({ level, low: 0, high: 0, count: 9, kinds: { queen: 9 } })),
    ...set,
  }) as BrilliantPage;

let drawn: Drawn;
let under: HTMLElement;
beforeEach(async () => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
  // jsdom has no popovers, so a menu is always in the page here.
  Object.assign(HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
  under = document.body.appendChild(document.createElement('div'));
  provide('starts:', { kinds: { queen: EASY }, themes: {} });
  provide('sets:training', { patterns: [], again: { due: 0, first: null, next_at: null, after_days: 1 } });
  provide('sets', []);
  provide('encyclopedia', { topics: [] });
  provide('progress', { mistakes: [], puzzles: { tried: 0, first_try: 0, rate: null, enough: 20, themes: [] } });
  provide('games:first', { games: [], total: 0 });
  provide('brilliant', page({ mine: missed(FIRST, 2) }));
  doing(() => visit('puzzles'));
  await act(async () => void (drawn = draw(<UnderPlace value={under}><Puzzles /></UnderPlace>)));
  // The level that was picked last is still picked.
  await pick('Beginner');
});
afterEach(() => {
  drawn.end();
  under.remove();
  workspace.keepNow();
  jest.useRealTimers();
});

const onBoard = () => workspace.onShow().line.start;
const button = (words: string, place: ParentNode = drawn.box) => [...place.querySelectorAll<HTMLElement>('button')].find((one) => one.textContent?.startsWith(words))!;
const pick = (level: string) => act(async () => button(level).click());
const pointAt = (words: string) =>
  act(async () => {
    button(words).focus();
    jest.advanceTimersByTime(100);
  });
/** What the button under the board begins. */
const begun = () => {
  doing(() => button('Solve it', under).click());
  expect(workspace.get().library).toBeNull();
  return onBoard();
};

test('another level brings its own puzzle onto the board, and that is the one to solve', async () => {
  await pointAt('Queen sacrifice');
  expect(onBoard()).toBe(EASY.fen);
  await pick('Strong');
  // Its puzzles are still on their way, and nothing has changed about the one that lies there.
  expect(onBoard()).toBe(EASY.fen);
  expect(under.textContent).toBe('Queen sacrificeThe queen is given up.Solve it');
  await act(async () => provide('starts:strong', { kinds: { queen: HARD }, themes: {} }));
  expect(onBoard()).toBe(HARD.fen);
  expect(button('Queen sacrifice').getAttribute('aria-current')).toBe('true');
  expect(begun()).toBe(HARD.fen);
});

test('once a missed move is solved the next one lies there, as soon as the answer says so', async () => {
  await pointAt('2 brilliant moves you missed');
  expect(onBoard()).toBe(FIRST.fen);
  await act(async () => provide('brilliant', page({ mine: missed(SECOND, 1) })));
  expect(onBoard()).toBe(SECOND.fen);
  expect(begun()).toBe(SECOND.fen);
});

test('one that is gone from the page is still what its button opens while it lies there', async () => {
  await pointAt('Queen sacrifice');
  await pick('Master');
  await act(async () => provide('starts:master', { kinds: {}, themes: {} }));
  expect(button('Queen sacrifice')).toBeUndefined();
  expect(onBoard()).toBe(EASY.fen);
  expect(begun()).toBe(EASY.fen);
});
