/** The browser's Back and Forward, as the page uses them: through places, and out of what lies over the page. */
import type * as OverModule from '../over';
import type * as MovesModule from '../store/moves';
import type * as ThreadsModule from '../store/threads';
import type * as WorkspaceModule from '../store/workspace';
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';
import type * as HistoryModule from './history';

const load = () => ({
  ...jest.requireActual<typeof WorkspaceModule>('../store/workspace'),
  ...jest.requireActual<typeof OverModule>('../over'),
  ...jest.requireActual<typeof HistoryModule>('./history'),
  threads: jest.requireActual<typeof ThreadsModule>('../store/threads'),
  move: jest.requireActual<typeof MovesModule>('../store/moves').move,
});

let browser: FakeBrowser;
let page: FakeWindow<ReturnType<typeof load>>;
const later = (ms = 1000) => jest.advanceTimersByTime(ms);
const open = (path = '/', follows = true) => {
  page = browser.open(load, '', path);
  if (follows) page.run(({ follow }) => follow());
  later();
};
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-24T00:00:00Z') });
  browser = new FakeBrowser();
});
afterEach(() => {
  browser.end();
  jest.useRealTimers();
});

const go = (steps: number) => {
  page.run(() => window.history.go(steps));
  later();
};
const url = () => page.run(() => window.location.pathname);
const visit = (...to: Parameters<typeof ThreadsModule.openLibrary> extends [unknown, ...infer Rest] ? Rest : never) =>
  page.run(({ workspace, threads }) => workspace.update((space) => threads.openLibrary(space, ...to)));
const leave = () => page.run(({ workspace, threads }) => workspace.update(threads.closeLibrary));
/** Another thread with a move in it. Gives its address. */
const begin = (id: string) => {
  page.run(({ workspace, threads, move }) => {
    workspace.update((space) => threads.newThread(space, { thread: id, board: `${id}-b` }, Date.now()));
    workspace.change((board) => move({ ...board, opponent: null }, 'e2e4', 0));
  });
  later();
  return url();
};
const deletes = (id: string) => page.run(({ workspace, threads }) => workspace.update((space) => threads.closeThread(space, id, { thread: 'x', board: 'x-b' }, Date.now())));
/** Opens something over the page, and says whether it was closed from outside. */
const lay = () => {
  const closed = jest.fn();
  const lift = page.run(({ layOver }) => layOver(closed));
  later();
  return { closed, lift: () => page.run(lift) };
};

test('Back and Forward go through pages, what they have open, and threads', () => {
  open();
  visit('encyclopedia');
  later();
  visit('encyclopedia', 'endgames/lucena');
  later();
  const thread = begin('t2');
  const seen = [url()];
  for (const step of [-1, -1, -1, 1, 1, 1]) {
    go(step);
    seen.push(url());
  }
  expect(seen).toEqual([thread, '/encyclopedia/endgames/lucena', '/encyclopedia', '/', '/encyclopedia', '/encyclopedia/endgames/lucena', thread]);
  expect(page.run(({ workspace }) => workspace.get())).toMatchObject({ library: null, at: null });
});

test('a page knows whether it was come back to, or opened again', () => {
  open();
  const wentBack = () => page.run((app) => app.wentBack());
  begin('t2');
  visit('puzzles');
  later();
  begin('t3');
  expect(wentBack()).toBe(false);
  go(-1);
  expect([url(), wentBack()]).toEqual(['/puzzles', true]);
  visit('games');
  later();
  expect([url(), wentBack()]).toEqual(['/games', false]);
});

test('the way out of a page is a Back, so the page is not in the way afterwards', () => {
  open();
  const thread = begin('t2');
  visit('games');
  later();
  leave();
  later();
  expect(url()).toBe(thread);
  go(-1);
  expect(url()).toBe('/');
});

test('threads that a held key goes past leave no trace', () => {
  open();
  begin('t2');
  begin('t3');
  begin('t4');
  const goes = (id: string) => page.run(({ workspace, threads }) => workspace.update((space) => threads.openThread(space, id)));
  goes('t2');
  later(30);
  goes('t3');
  later(30);
  goes('t2');
  later();
  go(-1);
  expect(url()).toBe('/thread/t4');
});

test('a thread that was deleted is gone past, and never out of the app', () => {
  open();
  // The first one is the thread that was there already.
  const first = begin('t2');
  begin('t3');
  begin('t4');
  deletes('t3');
  go(-1);
  expect(url()).toBe(first);
  go(1);
  expect(url()).toBe('/thread/t4');
  // The one on show goes too: what comes in its place has its entry.
  deletes('t4');
  later();
  expect(url()).toBe(first);
  deletes(first.slice('/thread/'.length));
  later();
  for (let step = 0; step < 4; step++) go(-1);
  expect(page.run(({ workspace }) => workspace.get().threads)).toHaveLength(1);
  expect(url()).toBe('/');
});

describe('something over the page', () => {
  test('is closed by Back, also on the first screen of all, and Forward does not bring it back', () => {
    open();
    const under = lay();
    const top = lay();
    go(-1);
    expect([under.closed, top.closed].map((one) => one.mock.calls.length)).toEqual([0, 1]);
    go(-1);
    expect(under.closed).toHaveBeenCalledTimes(1);
    expect(url()).toBe('/');
    go(1);
    visit('games');
    later();
    go(-1);
    expect(url()).toBe('/');
  });

  test('that is closed in another way leaves nothing to go back to', () => {
    open();
    visit('games');
    later();
    lay().lift();
    later();
    go(-1);
    expect(url()).toBe('/');
  });

  test('that leads to a place gives its entry to that place', () => {
    open();
    visit('games');
    later();
    const drawer = lay();
    const menu = lay();
    menu.lift();
    visit('puzzles');
    drawer.lift();
    later();
    expect(url()).toBe('/puzzles');
    go(-1);
    expect(url()).toBe('/games');
    go(-1);
    expect(url()).toBe('/');
  });
});

describe('an address', () => {
  test('opens its page, that of the app alone goes on where the player was, and one that leads nowhere to the start page', () => {
    open('/lessons/step:rules');
    expect(page.run(({ workspace }) => workspace.get())).toMatchObject({ library: 'lessons', at: 'step:rules' });
    page.close();
    open('/');
    expect(url()).toBe('/lessons/step:rules');
    for (const nowhere of ['/thread/gone', '/about/us']) {
      page.close();
      open(nowhere);
      expect(url()).toBe('/');
      expect(page.run(({ workspace }) => workspace.get())).toMatchObject({ library: null, at: null });
    }
  });
});

test('the steps of a first visit are gone once the app is on show', () => {
  open('/', false);
  const name = lay();
  const level = lay();
  name.lift();
  level.lift();
  page.run(({ follow }) => follow());
  later();
  visit('games');
  later();
  go(-1);
  expect(url()).toBe('/');
  go(-1);
  expect(url()).toBe('/');
});

test.each(['/join', '/thread/of-somebody-else', '/games'])('what was begun on a first visit that %s led to is what the app shows', (link) => {
  open(link, false);
  page.run(({ beginHere }) => beginHere());
  const asks = lay();
  page.run(({ workspace, move }) => workspace.change((board) => move({ ...board, opponent: null }, 'e2e4', 0)));
  const begun = page.run(({ workspace }) => workspace.active().id);
  asks.lift();
  page.run(({ follow }) => follow());
  later();
  expect(url()).toBe(`/thread/${begun}`);
  expect(page.run(({ workspace }) => workspace.get())).toMatchObject({ library: null, active: begun });
});

test('somebody new in a window that another player has left begins with their own', () => {
  open();
  begin('t2');
  page.run(({ beginHere }) => beginHere());
  expect([url(), page.run(() => window.history.state)]).toMatchObject(['/', { place: { spot: null, before: null } }]);
});
