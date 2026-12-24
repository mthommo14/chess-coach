/** Whose threads the store keeps: a first visit that ends with a player, one that is taken back, and several players. */
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';

import type * as PlayerModule from '@/api/player';
import type * as MovesModule from './moves';
import type * as WorkspaceModule from './workspace';

const load = () => ({
  ...jest.requireActual<typeof WorkspaceModule>('./workspace'),
  ...jest.requireActual<typeof PlayerModule>('@/api/player'),
  move: jest.requireActual<typeof MovesModule>('./moves').move,
});
type Page = FakeWindow<ReturnType<typeof load>>;

let browser: FakeBrowser;
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-24T00:00:00Z') });
  browser = new FakeBrowser();
});
afterEach(() => {
  browser.end();
  jest.useRealTimers();
});

const settle = () => jest.advanceTimersByTime(1000);
const plays = (page: Page, uci: string) => page.run(({ workspace, move }) => workspace.change((board) => move({ ...board, opponent: null }, uci, Date.now())));
const lines = (page: Page) => page.run(({ workspace }) => workspace.get().threads.map((thread) => thread.boards[0]!.line.moves.map((one) => one.san)));
const opens = (page: Page, player: string | null) => page.run(({ workspace }) => workspace.openAs(player));
const hands = (page: Page, player: string | null) => page.run(({ workspace }) => workspace.handTo(player));
const chosen = (page: Page) => page.run(({ chosenPlayer }) => chosenPlayer());
const isKept = (page: Page) => page.run(({ workspace }) => workspace.isKept());
const kept = (end: string) => [...browser.kept.keys()].filter((key) => key.startsWith('chess-coach.thread') && key.includes(end));

/** A first visit in which somebody has played a move before they said who they are. */
const visit = () => {
  const page = browser.open(load);
  opens(page, 'new');
  plays(page, 'e2e4');
  return page;
};

test('a browser that has kept nothing says so, and one with threads can open at once', () => {
  const page = browser.open(load);
  expect(isKept(page)).toBe(false);
  plays(page, 'e2e4');
  settle();
  expect(isKept(browser.open(load))).toBe(true);
});

describe('a first visit', () => {
  test('ends with the board as it was, and that is the new player’s', () => {
    const page = visit();
    hands(page, 'p1');
    expect(lines(page)).toEqual([['e4']]);
    expect(chosen(page)).toBe('p1');
    page.close();
    const again = browser.open(load);
    expect(chosen(again)).toBe('p1');
    expect(lines(again)).toEqual([['e4']]);
  });

  test('leaves nothing behind for the next one', () => {
    const page = visit();
    settle();
    hands(page, 'p1');
    settle();
    expect(kept('@new')).toEqual([]);
    const other = browser.open(load);
    opens(other, 'new');
    expect(lines(other)).toEqual([[]]);
  });

  test('that is not finished is there again, and nobody else’s', () => {
    const page = visit();
    page.close();
    const again = browser.open(load);
    expect(chosen(again)).toBeNull();
    expect(lines(again)).toEqual([[]]);
    opens(again, 'new');
    expect(lines(again)).toEqual([['e4']]);
  });

  test('can end with the usual player, whose names have no ending', () => {
    const page = visit();
    hands(page, null);
    settle();
    expect(kept('@')).toEqual([]);
    expect(lines(browser.open(load))).toEqual([['e4']]);
  });

  test('taken back goes on as a first visit, with what was done', () => {
    const page = visit();
    hands(page, 'p1');
    plays(page, 'e7e5');
    hands(page, 'new');
    expect(lines(page)).toEqual([['e4', 'e5']]);
    settle();
    expect(kept('@p1')).toEqual([]);
  });
});

test('two players in one browser never see each other’s threads', () => {
  const page = browser.open(load);
  plays(page, 'e2e4');
  opens(page, 'p1');
  expect(lines(page)).toEqual([[]]);
  plays(page, 'd2d4');
  // It was not saved yet when they changed back.
  opens(page, null);
  expect(lines(page)).toEqual([['e4']]);
  opens(page, 'p1');
  expect(lines(page)).toEqual([['d4']]);
});
