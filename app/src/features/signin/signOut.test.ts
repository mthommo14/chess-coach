/** Signing out of a browser that several players have used: what only this browser has of each of them goes up as theirs first. */
import '../../../dev/fake-page';

import version1 from '../../../dev/fixtures/browser-version-1.json';

import type * as PlayerModule from '@/api/player';
import type { AttemptRequest } from '@/api/types';
import type * as ToldModule from '@/features/desktop/library/progress/told';
import type * as WorkspaceModule from '@/features/desktop/store/workspace';
import type * as QueueModule from '@/features/puzzle/attemptQueue';

import type * as ForgetModule from './forget';
import type * as SignOutModule from './signOut';

jest.mock('@/lib/storage', () => jest.requireActual('@/lib/storage.web'));

type Whose = string | null;
interface Asked {
  readonly player: string;
  readonly what: string;
  readonly body: { readonly thread?: { readonly name: string }; readonly puzzle_id?: string } | null;
}

/** The hosted copy, as far as this asks it. Each player has their own threads and results there, by the header of the request. */
class Server {
  players = ['main', 'friend'];
  signedIn = true;
  /** What a request gets instead of its answer: the status and the code of a refusal, or null when it reaches nobody. */
  trouble: (one: Asked) => readonly [number, string] | null | undefined = () => undefined;
  asked: Asked[] = [];
  /** What has arrived, each with whose it is there. */
  readonly names = new Map<string, string>();
  readonly gone: string[] = [];
  readonly results: string[] = [];

  readonly answer = async (url: string, { method = 'GET', headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const path = url.replace(/^.*\/api/, '');
    const one: Asked = { player: headers['X-Chess-Player'] ?? 'main', what: `${method} ${path}`, body: body ? (JSON.parse(body) as Asked['body']) : null };
    this.asked.push(one);
    const trouble = this.trouble(one);
    if (trouble === null) throw new TypeError('Failed to fetch');
    const about = !/^\/(health|sign-out|account)$/.test(path);
    if (trouble) return this.say({ error: { code: trouble[1], message: 'Not now.' } }, trouble[0]);
    if (about && !this.signedIn) return this.say({ error: { code: 'unauthorized', message: 'Sign in first.' } }, 401);
    if (about && !this.players.includes(one.player)) return this.say({ error: { code: 'not_found', message: 'There is no such player here.' } }, 404);
    if (path === '/health') return this.say({ ok: true, hosted: true, signed_in: this.signedIn, session_ends: null, claude: 'ready', players: this.signedIn ? this.players.map((id) => ({ id })) : [] });
    if (method === 'PUT') this.names.set(path, `${one.player}: ${one.body!.thread!.name}`);
    if (method === 'DELETE') this.gone.push(`${one.player}: ${path}`);
    if (path === '/attempts') this.results.push(`${one.player}: ${one.body!.puzzle_id}`);
    return this.say(method === 'GET' || path === '/attempts' || path === '/sign-out' ? { ok: true } : { rev: this.asked.length, theirs: null });
  };
  private readonly say = (body: object, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'one' }, json: async () => body, text: async () => JSON.stringify(body) });

  get threads() {
    return [...this.names.values()].sort();
  }
  isOut = () => this.asked.some(({ what }) => what === 'POST /sign-out');
}

const LOOKS = 'chess-coach.desktop-appearance.v1';
const kept = () => Object.keys(window.localStorage).sort();
const attempt = (puzzle: string): AttemptRequest => ({ set_id: 'set_1', puzzle_id: puzzle, result: 'solved', first_try: true, mistakes: 0, hints: 0, ms: 1000 });

let server: Server;
const before = globalThis.fetch;

/** The page is loaded, as whoever is chosen in this browser. */
function visit() {
  jest.resetModules();
  return {
    ...jest.requireActual<typeof WorkspaceModule>('@/features/desktop/store/workspace'),
    ...jest.requireActual<typeof QueueModule>('@/features/puzzle/attemptQueue'),
    ...jest.requireActual<typeof PlayerModule>('@/api/player'),
    ...jest.requireActual<typeof ToldModule>('@/features/desktop/library/progress/told'),
    ...jest.requireActual<typeof ForgetModule>('./forget'),
    ...jest.requireActual<typeof SignOutModule>('./signOut'),
  };
}

/** Somebody is at this browser without the server: a thread with a name, and the results of puzzles. */
async function plays(player: Whose, name: string, ...puzzles: string[]) {
  const trouble = server.trouble;
  server.trouble = () => null;
  const page = visit();
  page.workspace.openAs(player);
  page.workspace.changeThread((thread) => ({ ...thread, name, asked: 'Why?' }));
  page.workspace.keepNow();
  for (const puzzle of puzzles) await page.submitAttempt(attempt(puzzle));
  server.trouble = trouble;
  server.asked = [];
}

/** The page is opened again as `player`, and "Sign out" is pressed there. */
async function leaves(player: Whose = null, meant = false) {
  window.localStorage.setItem('chess-coach.player.v1', player ?? '');
  if (player === null) window.localStorage.removeItem('chess-coach.player.v1');
  return visit().signOut(meant);
}

beforeAll(visit, 60_000);
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2027-01-15T04:00:00Z'), advanceTimers: true });
  server = new Server();
  globalThis.fetch = server.answer as unknown as typeof fetch;
  window.localStorage.clear();
  window.localStorage.setItem(LOOKS, '{}');
  jest.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom cannot go to another page
});
afterEach(() => {
  globalThis.fetch = before;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('what each of them has only here goes up as theirs, and then nothing of anybody is left', async () => {
  await plays('friend', 'Evening', 'p1', 'p2');
  await plays(null, 'Morning', 'p3');
  await leaves();
  expect(server.threads).toEqual(['friend: Evening', 'main: Morning']);
  expect(server.results).toEqual(['friend: p1', 'friend: p2', 'main: p3']);
  expect(server.isOut()).toBe(true);
  expect(kept()).toEqual([LOOKS]);
});

test.each([
  ['the network is gone', null],
  ['the server trips over it', [500, 'internal'] as const],
])('a result that did not go because %s is not thrown away, whoever’s it is', async (_, trouble) => {
  for (const whose of ['friend', null]) {
    window.localStorage.clear();
    await plays(whose, 'Evening', 'p1');
    const queue = `chess-coach.pending-attempts.v1${whose ? `@${whose}` : ''}`;
    const waits = window.localStorage.getItem(queue);
    expect(waits).toContain('p1');
    server.trouble = ({ what }) => (what === 'POST /attempts' ? trouble : undefined);
    await expect(leaves()).rejects.toThrow();
    expect(server.isOut()).toBe(false);
    expect(window.localStorage.getItem(queue)).toBe(waits);
    server.trouble = () => undefined;
    await leaves();
    expect(server.results.at(-1)).toBe(`${whose ?? 'main'}: p1`);
  }
});

test('a thread that the server does not take is named, whoever’s it is, and goes only with a yes', async () => {
  await plays('friend', 'Evening');
  await plays(null, 'Morning');
  server.trouble = ({ player, what }) => (player === 'friend' && what.startsWith('PUT') ? [400, 'bad_request'] : undefined);
  expect(await leaves()).toEqual({ threads: ['Evening'], results: 0 });
  expect(server.isOut()).toBe(false);
  expect(kept().some((key) => key.startsWith('chess-coach.thread.v2@friend:'))).toBe(true);
  await leaves(null, true);
  expect(server.threads).toEqual(['main: Morning']);
  expect(server.isOut()).toBe(true);
  expect(kept()).toEqual([LOOKS]);
});

test('results that the server refuses are counted, whoever’s they are', async () => {
  await plays('friend', 'Evening', 'p1', 'p2');
  await plays(null, 'Morning', 'p3');
  server.trouble = ({ what, body }) => (what === 'POST /attempts' && body!.puzzle_id !== 'p2' ? [404, 'not_found'] : undefined);
  expect(await leaves()).toEqual({ threads: [], results: 2 });
  expect(server.isOut()).toBe(false);
  expect(server.results).toEqual(['friend: p2']);
});

test('what is here of a player who was removed is named and waits for a yes, and keeps nobody signed in for good', async () => {
  await plays('friend', 'Evening', 'p1');
  await plays(null, 'Morning', 'p2');
  server.players = ['main'];
  const theirs = () => kept().filter((key) => key.includes('@friend')).map((key) => window.localStorage.getItem(key));
  const before = theirs();
  expect(await leaves()).toEqual({ threads: ['Evening'], results: 1 });
  expect(theirs()).toEqual(before);
  expect(server.asked.filter(({ player }) => player === 'friend')).toEqual([]);
  // Brought back, they are a player like any other.
  server.players = ['main', 'friend'];
  await leaves();
  expect(server.threads).toEqual(['friend: Evening', 'main: Morning']);
  expect(server.results).toEqual(['main: p2', 'friend: p1']);
});

test('the player on the page can be the one who was removed', async () => {
  await plays('friend', 'Evening', 'p1');
  server.players = ['main'];
  expect(await leaves('friend')).toEqual({ threads: ['Evening'], results: 1 });
  await leaves('friend', true);
  expect(server.isOut()).toBe(true);
  expect(kept()).toEqual([LOOKS]);
});

test('a thread that another player deleted without the server is deleted there', async () => {
  await plays('friend', 'Evening');
  const id = kept().find((key) => key.startsWith('chess-coach.thread.v2@friend:'))!.split(':')[1]!;
  window.localStorage.setItem('chess-coach.carried.v1@friend', JSON.stringify({ rev: 3, gone: ['t_old'], me: 'w_1' }));
  await leaves();
  expect(server.gone).toEqual(['friend: /threads/t_old']);
  expect([...server.names.keys()]).toEqual([`/threads/${id}`]);
});

test('what version 1 kept for another player goes up as threads', async () => {
  for (const [key, value] of Object.entries(version1)) {
    window.localStorage.setItem(key.replace(/^(chess-coach\.boards?\.v1)/, '$1@friend'), JSON.stringify(value));
  }
  server.trouble = ({ what }) => (what === 'POST /sign-out' ? [500, 'internal'] : undefined);
  await expect(leaves()).rejects.toThrow();
  const sent = [...server.names.keys()];
  expect(sent).toHaveLength(5);
  // Asked again, they are the same ones.
  await expect(leaves()).rejects.toThrow();
  expect([...server.names.keys()]).toEqual(sent);
  expect(kept().filter((key) => key.startsWith('chess-coach.board'))).toEqual([]);
});

test('when the session has ended already, what is only here waits until somebody is in again', async () => {
  await plays('friend', 'Evening', 'p1');
  server.signedIn = false;
  const before = kept();
  await leaves();
  expect(kept().filter((key) => before.includes(key))).toEqual(before.filter((key) => key !== 'chess-coach.player.v1'));
  server.signedIn = true;
  await leaves();
  expect([server.threads, server.results]).toEqual([['friend: Evening'], ['friend: p1']]);
  expect(kept()).toEqual([LOOKS]);
});

test('with nothing to send, a session that has ended already is no reason to keep anything', async () => {
  server.signedIn = false;
  window.localStorage.setItem('chess-coach.answer:path', 'x');
  await leaves();
  expect(kept()).toEqual([LOOKS]);
});

test('a deleted account leaves nothing here, and the page after it says so once, not the one that is going', async () => {
  await plays('friend', 'Evening', 'p1');
  const page = visit();
  await page.deleteAccount();
  expect(server.asked.map(({ what }) => what)).toEqual(['DELETE /account']);
  expect(kept()).toEqual([LOOKS]);
  // Something else that was still being asked for may bring this page to the door as well.
  expect(page.wasDeleted()).toBe(false);
  const next = visit();
  expect([next.wasDeleted(), next.wasDeleted()]).toEqual([true, false]);
});

/** Both players have put away that accuracy is counted more strictly, or were new here. */
function bothAreTold() {
  for (const player of ['friend', null]) {
    const page = visit();
    page.becomePlayer(player);
    page.noteTold();
  }
}
const isToldAs = (player: Whose): boolean => {
  const page = visit();
  page.becomePlayer(player);
  return page.isTold();
};

test('who needs no telling that accuracy is counted more strictly is not told after a sign-out either', async () => {
  bothAreTold();
  await plays('friend', 'Evening', 'p1');
  await leaves();
  expect(server.isOut()).toBe(true);
  expect(['friend', null, 'another'].map(isToldAs)).toEqual([true, true, false]);
  expect(kept().filter((key) => /thread|attempts/.test(key))).toEqual([]);
});

test('with a deleted account that is forgotten too', async () => {
  bothAreTold();
  await visit().deleteAccount();
  expect(kept()).toEqual([LOOKS]);
});

test('a second press while it is still going on asks for nothing more', async () => {
  await plays('friend', 'Evening', 'p1');
  window.localStorage.removeItem('chess-coach.player.v1');
  const page = visit();
  await Promise.all([page.signOut(), page.signOut()]);
  expect(server.asked.map(({ what }) => what.split('/').slice(0, 2).join('/'))).toEqual(['GET /health', 'PUT /threads', 'POST /attempts', 'POST /sign-out']);
});
