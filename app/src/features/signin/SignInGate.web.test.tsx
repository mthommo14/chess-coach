/** The hosted copy for somebody who has been here before: open at once while the session holds, and closed when it does not. */
import { draw, type Drawn } from '../../../dev/fake-page';

import { act } from 'react';

import { api, ApiError } from '@/api/client';
import { sessionEnded, setSite } from '@/api/site';
import type { Health, Player } from '@/api/types';
import { keepAnswer, keepAnswers, placeOf } from '@/features/desktop/answers';
import { workspace } from '@/features/desktop/store/workspace';
import { setTimeZone, timeZone } from '@/lib/time';

import { SignInGate } from './SignInGate.web';
import { signOut } from './signOut';

jest.mock('@/features/desktop/shell/first/Reading', () => ({ Reading: () => null }));
jest.mock('@/features/desktop/shell/First', () => ({ First: () => 'The first visit' }));

const SESSION = 'chess-coach.session.v1';
const PATH = 'chess-coach.answer:path';
const alex: Player = { id: 'main', site: 'chess.com', username: 'example_player', name: 'Alex', time_zone: 'Australia/Perth', time_class: 'rapid', since: null, added_here: false };
const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const before = new Date(Date.now() - 1000).toISOString();
const inside = { ok: true, hosted: true, signed_in: true, session_ends: soon, account: { email: 'alex@example.com', owner: true, link_asked: true }, claude: 'ready', players: [alex] } as unknown as Health;
const outside = { ...inside, signed_in: false, session_ends: null, account: null, players: [] } as Health;

// The document of the tests has none, and a browser without one says null.
Object.assign(window, { visualViewport: null });

let answers!: (health: Health) => void;
let page: Drawn;

/** Opens the hosted copy in a browser that has threads, with this date of its session. */
function open(ends: string | null) {
  window.localStorage.clear();
  if (ends !== null) window.localStorage.setItem(SESSION, ends);
  keepAnswer('path', PATH, { now: 'rook' }, false);
  keepAnswer('path', `${PATH}@p2`, { now: 'pawn' }, false);
  jest.spyOn(workspace, 'isKept').mockReturnValue(true);
  jest.spyOn(api, 'health').mockReturnValue(new Promise<Health>((done) => (answers = done)));
  setSite({ hosted: true, access: 'checking', players: null });
  page = draw(<SignInGate><p>The app</p></SignInGate>);
}
const say = (health: Health) => act(async () => answers(health));
const isOpen = () => page.box.textContent === 'The app';

afterEach(() => {
  page.end();
  jest.restoreAllMocks();
});

test('it opens before the server has answered while the session holds, and stays as it is after', async () => {
  open(soon);
  expect(isOpen()).toBe(true);
  await say(inside);
  expect(isOpen()).toBe(true);
  expect(window.localStorage.getItem(SESSION)).toBe(soon);
  // Somebody else was removed, perhaps on another device.
  expect(window.localStorage.getItem(PATH)).not.toBeNull();
  expect(window.localStorage.getItem(`${PATH}@p2`)).toBeNull();
});

test('the page as it was last does not lie over the sign-in when the session was ended somewhere else', async () => {
  const give = jest.fn();
  open(soon);
  window.firstScreen = { drawn: 'the app', give };
  await say(inside);
  expect(give).not.toHaveBeenCalled();
  act(() => setSite({ hosted: true, access: 'out', players: [] }));
  expect(give).toHaveBeenCalledTimes(1);
  delete window.firstScreen;
});

test('what somebody in another zone has begun to write keeps its place when the server answers', async () => {
  const script = document.createElement('script');
  script.setAttribute('src', '/_expo/app.js');
  document.head.append(script);
  const london = { ...alex, time_zone: 'Europe/London' };
  window.localStorage.clear();
  window.localStorage.setItem(SESSION, soon);
  // An earlier test has signed out, and then nothing is kept any more.
  keepAnswers();
  keepAnswer('player', placeOf('player'), london, false);
  jest.spyOn(api, 'health').mockReturnValue(new Promise<Health>((done) => (answers = done)));
  setSite({ hosted: true, access: 'checking', players: null });
  page = draw(<SignInGate><input aria-label="Question" /></SignInGate>);
  expect(timeZone()).toBe('Europe/London');
  const box = page.box.querySelector('input')!;
  box.focus();
  await say({ ...inside, players: [london] });
  expect(document.activeElement).toBe(box);
  script.remove();
  setTimeZone('Australia/Perth');
});

test('it waits when the session has run out, and when there never was one', async () => {
  for (const ends of [before, null, 'nonsense']) {
    open(ends);
    expect(page.box.textContent).toBe('');
    page.end();
  }
  open(before);
  await say(inside);
  expect(isOpen()).toBe(true);
});

describe('signing out', () => {
  /** A thread that has not gone to the server yet. */
  const evening = () => workspace.changeThread((thread) => ({ ...thread, name: `Evening ${Date.now()}`, asked: 'Why?' }));

  test('is refused while something of the player’s is only in this browser and cannot go up', async () => {
    open(soon);
    await say(inside);
    evening();
    jest.spyOn(api, 'keepThread').mockRejectedValue(new ApiError('unavailable', 'away', null));
    const out = jest.spyOn(api, 'signOut').mockResolvedValue({ ok: true } as never);
    await expect(signOut()).rejects.toThrow('away');
    expect(out).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(SESSION)).toBe(soon);
  });

  test('waits for a yes when the server does not take a thread, which would be gone', async () => {
    open(soon);
    await say(inside);
    evening();
    const { name } = workspace.active();
    jest.spyOn(api, 'keepThread').mockRejectedValue(new ApiError('bad_request', 'too many', 400));
    const out = jest.spyOn(api, 'signOut').mockResolvedValue({ ok: true } as never);
    expect(await signOut()).toEqual({ threads: [name], results: 0 });
    expect(out).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(SESSION)).toBe(soon);

    jest.spyOn(workspace, 'end').mockReturnValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot go to another page
    await signOut(true).catch(() => undefined);
    expect(out).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(SESSION)).toBeNull();
  });
});

describe('an account', () => {
  const kept = () => Object.keys(window.localStorage).filter((key) => key.includes('chess-coach.thread')).map((key) => key.replace(/:.*/, ''));
  const has = (key: string) => window.localStorage.getItem(key) !== null;
  const own: Player = { ...alex, id: 'p7', since: '2026-09-27', added_here: true };

  /** Somebody has played here and left without signing out, and their session is over. */
  async function leftBy(id: string) {
    open(before);
    workspace.openAs(id);
    workspace.changeThread((thread) => ({ ...thread, name: 'Theirs', asked: 'Why?' }));
    workspace.keepNow();
    window.localStorage.setItem('chess-coach.who.v1', JSON.stringify({ email: 'sam@example.com', ends: Date.parse(before), state: 'in' }));
    window.localStorage.setItem('chess-coach.desktop-appearance.v1', '{}');
    window.localStorage.setItem('chess-coach.next-game.v1', '{}');
    window.sessionStorage.setItem('chess-coach.games.v1@p1', '{"words":"example_friend"}');
    expect(kept()).toContain('chess-coach.thread.v2@p1');
  }

  test('that is new goes to the first visit, and nothing of who was here before is left', async () => {
    await leftBy('p1');
    await say({ ...inside, account: { email: 'alex@example.com', owner: false, link_asked: false }, players: [] });
    expect(page.box.textContent).toBe('The first visit');
    expect(kept().filter((key) => !key.endsWith('@new'))).toEqual([]);
    expect(['chess-coach.next-game.v1', 'chess-coach.desktop-appearance.v1'].map(has)).toEqual([false, true]);
    expect(Object.keys(window.sessionStorage).filter((key) => key.endsWith('@p1'))).toEqual([]);
    // There is nothing yet that the app could open with before the server has answered.
    expect(has(SESSION)).toBe(false);
  });

  test('that comes back finds what it left, and what is of no player', async () => {
    await leftBy('p1');
    await say({ ...inside, account: { email: 'Sam@example.com', owner: false, link_asked: true }, players: [{ ...own, id: 'p1' }] });
    expect(isOpen()).toBe(true);
    expect(kept()).toContain('chess-coach.thread.v2@p1');
    expect(has('chess-coach.next-game.v1')).toBe(true);
    expect(window.localStorage.getItem(SESSION)).toBe(soon);
  });

  test('that is not the owner’s has nothing of the usual player', async () => {
    open(before);
    workspace.openAs(null);
    workspace.changeThread((thread) => ({ ...thread, name: 'The owner’s', asked: 'Why?' }));
    workspace.keepNow();
    expect(kept()).toContain('chess-coach.thread.v2');
    await say({ ...inside, account: { email: 'alex@example.com', owner: false, link_asked: true }, players: [own] });
    expect(isOpen()).toBe(true);
    expect(kept()).not.toContain('chess-coach.thread.v2');
  });

  test('that was made in another window is found when somebody comes back to this one', async () => {
    open(null);
    await say(outside);
    expect(page.box.textContent).toContain('A chess coach you can talk to.');
    jest.spyOn(api, 'health').mockResolvedValue({ ...inside, account: { email: 'alex@example.com', owner: false, link_asked: false }, players: [] } as Health);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(page.box.textContent).toBe('The first visit');
  });
});

describe('somebody else than before in the same page', () => {
  const NAMES = ['alex@example.com', 'sam@example.com'] as const;
  const [first, second] = NAMES.map((email) => ({ ...inside, account: { email, owner: false, link_asked: false }, players: [] }) as Health) as [Health, Health];
  const withGames: Health = { ...first, players: [{ ...alex, id: 'p7', added_here: true }] };

  /** How often the page was loaded from its beginning. jsdom cannot, and says so when that is at another address. */
  let loads: () => number;
  beforeEach(() => {
    const said = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    loads = () => said.mock.calls.filter(([what]) => String(what).includes('navigation')).length;
    window.history.replaceState(null, '', '/games');
  });
  afterEach(() => window.history.replaceState(null, '', '/'));

  /** Nobody can read or write what this browser keeps. */
  const blocked = () => {
    const closed = () => {
      throw new DOMException('Closed', 'SecurityError');
    };
    for (const name of ['getItem', 'setItem', 'removeItem', 'key'] as const) jest.spyOn(Storage.prototype, name).mockImplementation(closed);
  };
  /** The session was ended somewhere else, and then this one signs in here. */
  const thenComes = async (health: Health) => {
    act(() => sessionEnded());
    jest.spyOn(api, 'health').mockResolvedValue(health);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  };

  test.each([['kept', false], ['closed', true]])('has the page loaded again, once, so that nothing of the last one is in its memory (storage is %s)', async (_, isClosed) => {
    open(null);
    if (isClosed) blocked();
    await say(withGames);
    expect([isOpen(), loads()]).toEqual([true, 0]);
    await thenComes(second);
    expect(loads()).toBe(1);
    // The page that opens then is about the new one from the beginning, and stays.
    page.end();
    setSite({ hosted: true, access: 'checking', players: null });
    page = draw(<SignInGate><p>The app</p></SignInGate>);
    await act(async () => undefined);
    expect([page.box.textContent, loads()]).toEqual(['The first visit', 1]);
  });

  test('is not the same one who comes back, and nobody was before the first', async () => {
    open(null);
    await say(first);
    await thenComes(first);
    expect([page.box.textContent, loads()]).toEqual(['The first visit', 0]);
  });

  test('or the first with games of their own comes in also where nothing can be kept', async () => {
    for (const before of [second, outside]) {
      open(null);
      blocked();
      await say(before);
      const was = loads();
      await thenComes(withGames);
      expect(loads() - was).toBe(1);
      page.end();
    }
    open(null);
  });
});

/** These forget for good, as the page is loaded again after them, so they come last. */
test('a session that was ended somewhere else closes it, and what was kept is forgotten', async () => {
  open(soon);
  await say(outside);
  expect(isOpen()).toBe(false);
  expect(page.box.textContent).toContain('Send me a code');
  expect([SESSION, PATH].map((key) => window.localStorage.getItem(key))).toEqual([null, null]);
});

test('so does a request that is refused, and signing out leaves only how the app looks', async () => {
  open(soon);
  await say(inside);
  act(() => sessionEnded());
  expect(isOpen()).toBe(false);
  expect(window.localStorage.getItem(SESSION)).toBeNull();

  window.localStorage.setItem(PATH, 'x');
  window.localStorage.setItem('chess-coach.desktop-appearance.v1', '{}');
  window.sessionStorage.setItem('chess-coach.games.v1', '{"words":"example_friend"}');
  jest.spyOn(api, 'signOut').mockResolvedValue({ ok: true } as never);
  jest.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot go to another page
  const keep = jest.spyOn(api, 'keepThread').mockResolvedValue({ rev: 1, theirs: null });
  workspace.changeThread((thread) => ({ ...thread, name: 'Morning', asked: 'Why?' }));
  await signOut().catch(() => undefined);
  // What was only here is on the server first.
  expect(keep.mock.calls.map(([, { thread }]) => (thread as { name?: string }).name)).toEqual(['Morning']);
  expect(Object.keys(window.localStorage)).toEqual(['chess-coach.desktop-appearance.v1']);

  // Until the next page is there this one goes on, and as it goes it writes nothing down again.
  workspace.changeThread((thread) => ({ ...thread, name: 'Too late' }));
  window.dispatchEvent(new Event('pagehide'));
  expect(Object.keys(window.localStorage)).toEqual(['chess-coach.desktop-appearance.v1']);
  expect(Object.keys(window.sessionStorage)).toEqual([]);
});
