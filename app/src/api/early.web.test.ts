/** What the page asks for before the app is there, and how the app takes it. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import '../../dev/fake-page';

import { JSDOM } from 'jsdom';

import { api } from './client';
import { dropEarly } from './early.web';
import { becomePlayer } from './player';

jest.mock('./early', () => jest.requireActual('./early.web'));

const html = readFileSync(join(__dirname, '../../public/index.html'), 'utf8');

/** Opens public/index.html in a browser of its own, and says what it asked for. */
async function opened({ url = 'http://localhost/', hosted = false, kept = {} }: { readonly url?: string; readonly hosted?: boolean; readonly kept?: Record<string, string> }) {
  const asked: { readonly path: string; readonly headers: object; readonly at: string }[] = [];
  const { window: page } = new JSDOM(hosted ? html.replace('<html ', '<html data-hosted="yes" ') : html, {
    url,
    runScripts: 'dangerously',
    beforeParse(window) {
      for (const [key, value] of Object.entries(kept)) window.localStorage.setItem(key, value);
      Object.assign(window, {
        matchMedia: () => ({ matches: false }),
        fetch: (path: string, { headers }: { headers: object }) => {
          asked.push({ path, headers: { ...headers }, at: window.document.readyState });
          return Promise.reject(new Error('nobody there'));
        },
      });
    },
  });
  await new Promise((done) => setTimeout(done, 0));
  const { player } = page.early!;
  page.close();
  return { player, paths: asked.map(({ path }) => path), headers: asked[0]!.headers, at: asked[0]!.at };
}
const FOUR = ['/api/health', '/api/player', '/api/steps', '/api/strength'];
const soon = new Date(Date.now() + 60_000).toISOString();
const before = new Date(Date.now() - 60_000).toISOString();

test('the page asks for four things at most, after the script that everything waits for', async () => {
  expect(await opened({})).toEqual({ player: null, paths: FOUR, headers: {}, at: 'interactive' });
  expect(await opened({ kept: { 'chess-coach.player.v1': 'p2' } })).toMatchObject({ player: 'p2', paths: FOUR, headers: { 'X-Chess-Player': 'p2' } });
});

test('somebody new, or whose session is over, has nothing to ask for but who is here', async () => {
  expect(await opened({ url: 'http://localhost/?player=new', kept: { 'chess-coach.player.v1': 'p2' } })).toMatchObject({ player: 'new', paths: ['/api/health'] });
  expect((await opened({ hosted: true })).paths).toEqual(['/api/health']);
  expect((await opened({ hosted: true, kept: { 'chess-coach.session.v1': before } })).paths).toEqual(['/api/health']);
  expect((await opened({ hosted: true, kept: { 'chess-coach.session.v1': soon } })).paths).toEqual(FOUR);
});

describe('in the app', () => {
  const answer = (body: object, status = 200) => ({ ok: status === 200, status, headers: new Headers({ 'X-Chess-Build': 'one' }), json: async () => body, text: async () => JSON.stringify(body) }) as Response;
  const ask = jest.fn<Promise<Response>, [string, RequestInit]>();
  const early = (asked: Record<string, Promise<Response>>, player: string | null = null) => {
    window.early = { player, asked };
  };
  let now: jest.SpyInstance;
  beforeEach(() => {
    globalThis.fetch = ask as unknown as typeof fetch;
    ask.mockReset().mockImplementation(async () => answer({ from: 'the app' }));
    becomePlayer(null);
    now = jest.spyOn(performance, 'now').mockReturnValue(1000);
  });
  afterEach(() => {
    dropEarly();
    now.mockRestore();
  });

  test('an answer that is there is taken once', async () => {
    early({ '/strength': Promise.resolve(answer({ from: 'the page' })) });
    expect(await api.strength()).toEqual({ from: 'the page' });
    expect(ask).not.toHaveBeenCalled();
    expect(await api.strength()).toEqual({ from: 'the app' });
  });

  test('one that failed or was refused is asked for again', async () => {
    early({ '/strength': Promise.reject(new Error('offline')), '/player': Promise.resolve(answer({}, 401)) });
    expect(await api.strength()).toEqual({ from: 'the app' });
    expect(await api.player()).toEqual({ from: 'the app' });
  });

  test('one about another player is not taken', async () => {
    early({ '/player': Promise.resolve(answer({ from: 'the page' })) }, 'p2');
    expect(await api.player()).toEqual({ from: 'the app' });
  });

  test('one that nobody took for a long time is not taken any more', async () => {
    now.mockReturnValue(20_000);
    early({ '/strength': Promise.resolve(answer({ from: 'the page' })) });
    expect(await api.strength()).toEqual({ from: 'the app' });
  });

  test('a change makes all of them old', async () => {
    early({ '/player': Promise.resolve(answer({ from: 'the page' })) });
    await api.changePlayer({ name: 'Alex' });
    expect(await api.player()).toEqual({ from: 'the app' });
  });

  test('one that never comes is given up like any other', async () => {
    jest.useFakeTimers();
    early({ '/strength': new Promise(() => undefined) });
    const said = expect(api.strength()).rejects.toMatchObject({ code: 'unavailable', message: 'This is taking too long.' });
    await jest.advanceTimersByTimeAsync(30_000);
    await said;
    jest.useRealTimers();
  });
});
