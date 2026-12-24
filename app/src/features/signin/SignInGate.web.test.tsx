/** The hosted copy for somebody who has been here before: open at once while the session holds, and closed when it does not. */
import { draw, type Drawn } from '../../../dev/fake-page';

import { act } from 'react';

import { api } from '@/api/client';
import { sessionEnded, setSite } from '@/api/site';
import type { Health, Player } from '@/api/types';
import { keepAnswer } from '@/features/desktop/answers';
import { workspace } from '@/features/desktop/store/workspace';

import { SignInGate, signOut } from './SignInGate.web';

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
function open(ends: string | null, { threads = true } = {}) {
  window.localStorage.clear();
  if (ends !== null) window.localStorage.setItem(SESSION, ends);
  keepAnswer('path', PATH, { now: 'rook' }, false);
  keepAnswer('path', `${PATH}@p2`, { now: 'pawn' }, false);
  jest.spyOn(workspace, 'isKept').mockReturnValue(threads);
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

test('it waits when the session has run out, when there never was one, and when there is nothing to show', async () => {
  for (const [ends, threads] of [[before, true], [null, true], ['nonsense', true], [soon, false]] as const) {
    open(ends, { threads });
    expect(page.box.textContent).toBe('');
    page.end();
  }
  open(before);
  await say(inside);
  expect(isOpen()).toBe(true);
});

/** These two forget for good, as the page is loaded again after them, so they come last. */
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
  jest.spyOn(api, 'signOut').mockResolvedValue({ ok: true } as never);
  jest.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot go to another page
  await signOut().catch(() => undefined);
  expect(Object.keys(window.localStorage)).toEqual(['chess-coach.desktop-appearance.v1']);
});
