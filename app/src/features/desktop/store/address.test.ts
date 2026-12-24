import { addressOf, goTo, isSame, readAddress, spotOf, START, stepTo, type Spot } from './address';
import type { LibraryView, Workspace } from './model';
import { move } from './moves';
import { boardOnShow, changeBoard, changeThread, closeThread, newThread, newWorkspace, openLibrary, openThread } from './threads';

const NOW = 1_000_000;
const ids = (name: string) => ({ thread: name, board: `${name}-b` });
const begun = (space: Workspace) => changeBoard(space, boardOnShow(space).id, (board) => move({ ...board, opponent: null }, 'e2e4', NOW));
const page = (library: LibraryView, at: string | null = null, thread = 't1'): Spot => ({ thread, fresh: false, library, at });
const there = (thread: string): Spot => ({ thread, fresh: false, library: null, at: null });

const start = newWorkspace('t1', 'b1', NOW);
const one = begun(start);
/** Two threads with something in them, the second on show. */
const two = begun(newThread(one, ids('t2'), NOW));

describe('the place', () => {
  test('is a new thread until something happens in it, and typing is nothing yet', () => {
    expect(spotOf(start)).toEqual({ thread: 't1', fresh: true, library: null, at: null });
    expect(spotOf(changeThread(start, 't1', (thread) => ({ ...thread, draft: 'Wh' }))).fresh).toBe(true);
    expect(spotOf(one)).toEqual(there('t1'));
  });

  test('is the same for two new threads, and for a page whatever thread lies under it', () => {
    expect(isSame({ ...there('t1'), fresh: true }, { ...there('t9'), fresh: true })).toBe(true);
    expect(isSame(page('games', null, 't1'), page('games', null, 't2'))).toBe(true);
    expect(isSame(there('t1'), there('t2'))).toBe(false);
    expect(isSame(page('puzzles'), page('puzzles', 'new'))).toBe(false);
  });
});

describe('a step', () => {
  test('to another place is one to come back from', () => {
    expect(stepTo(there('t1'), there('t2'), null, two)).toBe('push');
    expect(stepTo(spotOf(start), there('t1'), null, one)).toBe('push');
    expect(stepTo(there('t2'), page('games', null, 't2'), there('t1'), two)).toBe('push');
  });

  test('out of a page to where it was entered from is that Back', () => {
    expect(stepTo(page('encyclopedia', 'endgames/lucena'), page('encyclopedia', 'endgames'), page('encyclopedia', 'endgames'), two)).toBe('back');
    expect(stepTo(page('games', null, 't2'), there('t2'), there('t2'), two)).toBe('back');
    // From somewhere else it is a step like any other, and so is going to another thread and back again.
    expect(stepTo(page('encyclopedia', 'endgames/lucena'), page('encyclopedia', 'endgames'), page('lessons'), two)).toBe('push');
    expect(stepTo(there('t2'), there('t1'), there('t1'), two)).toBe('push');
  });

  test('away from a thread that was deleted, or a move that was taken back, leaves nothing to go back to', () => {
    expect(stepTo(there('t2'), there('t1'), there('t1'), closeThread(two, 't2', ids('x'), NOW))).toBe('replace');
    expect(stepTo(there('t1'), spotOf(start), null, start)).toBe('replace');
  });
});

describe('going to a place', () => {
  const go = (space: Workspace, spot: Spot) => goTo(space, spot, ids('t9'), NOW);

  test('opens the thread, or the page with the thread under it', () => {
    expect(go(two, there('t1'))).toMatchObject({ active: 't1', library: null });
    expect(go(two, page('encyclopedia', 'endgames/lucena', 't1'))).toMatchObject({ active: 't1', library: 'encyclopedia', at: 'endgames/lucena' });
    expect(go(openLibrary(two, 'games'), page('games', null, 'gone'))).toMatchObject({ active: 't2', library: 'games' });
  });

  test('a new thread that has something in it by now is one more new thread', () => {
    const next = go(one, spotOf(start))!;
    expect(next.threads.map((thread) => thread.id)).toEqual(['t1', 't9']);
    expect(spotOf(next).fresh).toBe(true);
    const typed = changeThread(start, 't1', (thread) => ({ ...thread, draft: 'Wh' }));
    expect(go(openLibrary(typed, 'games'), spotOf(start))).toMatchObject({ active: 't1', threads: [{ draft: 'Wh' }] });
  });

  test('is not possible once the thread is gone', () => {
    expect(go(two, there('gone'))).toBeNull();
  });
});

describe('an address', () => {
  test('leads back to its place', () => {
    for (const spot of [there('t_a1_2'), page('games', null, ''), page('encyclopedia', 'endgames/lucena', ''), page('lessons', 'step:first steps', ''), page('ai', 'opus-5 stockfish/8?', '')]) {
      expect(readAddress(addressOf(spot))).toEqual(spot);
    }
    expect(addressOf(page('lessons', 'step:rules'))).toBe('/lessons/step:rules');
  });

  test('of a new thread is the bare one, which names no place', () => {
    expect(addressOf(spotOf(start))).toBe('/');
    expect(readAddress('/')).toBeNull();
  });

  test('does not hold what the player typed', () => {
    expect(addressOf(page('encyclopedia', '?my own words'))).toBe('/encyclopedia');
    expect(addressOf(spotOf(openThread(changeThread(two, 't1', (thread) => ({ ...thread, name: 'My secret' })), 't1')))).toBe('/thread/t1');
  });

  test('that nobody knows leads nowhere', () => {
    const spot = readAddress('/thread/gone');
    expect(spot).toEqual(there('gone'));
    expect(goTo(two, spot!, ids('t9'), NOW)).toBeNull();
  });

  test('that names nothing is the start page', () => {
    for (const path of ['/about', '/about/us', '/thread', '/thread/', '/%E0%A4%A']) expect(readAddress(path)).toEqual(START);
    expect(goTo(openLibrary(two, 'games'), START, ids('t9'), NOW)).toMatchObject({ library: null, at: null });
    expect(spotOf(goTo(two, START, ids('t9'), NOW)!).fresh).toBe(true);
  });
});
