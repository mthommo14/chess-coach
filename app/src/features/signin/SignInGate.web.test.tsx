/** The hosted copy for somebody who has been here before: open at once while the session holds, and closed when it does not. */
import { doing, draw, type Drawn } from '../../../dev/fake-page';

import { act } from 'react';

import { api, ApiError } from '@/api/client';
import { sessionEnded, setSite } from '@/api/site';
import type { Health, Player } from '@/api/types';
import { keepAnswer } from '@/features/desktop/answers';
import { workspace } from '@/features/desktop/store/workspace';

import { SignInGate } from './SignInGate.web';
import { signOut } from './signOut';

jest.mock('@/features/desktop/shell/first/Reading', () => ({ Reading: () => null }));
jest.mock('@/features/desktop/shell/First', () => ({ First: () => null }));

const SESSION = 'chess-coach.session.v1';
const PATH = 'chess-coach.answer:path';
const alex: Player = { id: 'main', site: 'chess.com', username: 'example_player', name: 'Alex', time_zone: 'Australia/Perth', time_class: 'rapid', added_here: false };
const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const before = new Date(Date.now() - 1000).toISOString();
const inside = { ok: true, hosted: true, signed_in: true, session_ends: soon, claude: 'ready', players: [alex] } as unknown as Health;
const outside = { ...inside, signed_in: false, session_ends: null, players: [] } as Health;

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

  test('where nobody is left it names what is here of somebody who was, and a yes signs out', async () => {
    open(soon);
    // Nothing is left of the tests before.
    workspace.keepNow();
    window.localStorage.clear();
    workspace.openAs('friend');
    evening();
    const { name } = workspace.active();
    workspace.openAs(null);
    await say({ ...inside, players: [] });
    expect(page.box.textContent).toContain('There is nobody here yet.');
    const out = jest.spyOn(api, 'signOut').mockResolvedValue({ ok: true } as never);
    jest.spyOn(workspace, 'end').mockReturnValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot go to another page
    const press = async (label: string) => {
      doing(() => [...page.box.querySelectorAll('button')].find((button) => button.textContent === label)!.click());
      await act(async () => new Promise((done) => setTimeout(done, 0)));
    };
    await press('Sign out');
    expect(page.box.querySelector('.toast span')!.textContent).toBe(`Signing out loses part of "${name}". It could not be saved.`);
    expect(out).not.toHaveBeenCalled();
    await press('Sign out anyway');
    expect(out).toHaveBeenCalledTimes(1);
    expect(Object.keys(window.localStorage).filter((key) => key.includes('@friend'))).toEqual([]);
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
