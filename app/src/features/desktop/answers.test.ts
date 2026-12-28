/** What a visit leaves for the next one: the last good answers, for each player apart. */
import '../../../dev/fake-page';

import type * as Client from '@/api/client';
import type * as Player from '@/api/player';

import type * as Answers from './answers';
import type * as Resource from './resource';

const settled = () => new Promise<void>((done) => setTimeout(done, 0));
const kept = () => Object.keys(window.localStorage).filter((name) => name.startsWith('chess-coach.answer:')).sort();

/** The page is loaded, as `player`, by a build of its own. */
function visit({ player = null, build = 'a' }: { readonly player?: string | null; readonly build?: string } = {}) {
  jest.resetModules();
  document.head.innerHTML = `<script type="text/plain" src="/_expo/static/js/web/index-${build}.js"></script>`;
  if (player === null) window.localStorage.removeItem('chess-coach.player.v1');
  else window.localStorage.setItem('chess-coach.player.v1', player);
  /* eslint-disable @typescript-eslint/no-require-imports */
  return {
    ...(require('./resource') as typeof Resource),
    ...(require('./answers') as typeof Answers),
    ...(require('@/api/player') as typeof Player),
    ...(require('@/api/client') as typeof Client),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

beforeEach(() => window.localStorage.clear());

test('the next visit begins with the last answer, says that it is from then, and asks again behind it', async () => {
  const first = visit();
  first.read('path', async () => ({ now: 'rook' }));
  await settled();

  const next = visit();
  let answers!: (path: object) => void;
  next.read('path', () => new Promise<object>((done) => (answers = done)));
  expect(next.stateOf('path')).toEqual({ data: { now: 'rook' }, error: null, missing: false, loading: true, kept: true });
  answers({ now: 'bishop' });
  await settled();
  expect(next.stateOf('path')).toEqual({ data: { now: 'bishop' }, error: null, missing: false, loading: false });
  expect(visit().keptAnswer('path')).toEqual({ data: { now: 'bishop' }, old: false });
});

test('an answer from the last visit stays when the server cannot be asked', async () => {
  visit().provide('walks', [{ id: 'w1' }]);
  const next = visit();
  next.read('walks', () => Promise.reject(new next.ApiError('unavailable', 'ChessBrain does not answer.', null)));
  await settled();
  expect(next.stateOf('walks')).toMatchObject({ data: [{ id: 'w1' }], error: 'ChessBrain does not answer.', loading: false });
});

test('what has changed since it was read stands at the next visit, and is not taken for how it is', async () => {
  const first = visit();
  first.provide('walks', [{ id: 'w1' }]);
  first.provide('path', { now: 'rook' });
  first.invalidate('walks');
  const next = visit();
  // Also what this visit has not read yet.
  next.invalidate('path');
  for (const key of ['walks', 'path']) next.read(key, () => new Promise(() => undefined));
  expect(next.stateOf('walks')).toMatchObject({ data: [{ id: 'w1' }], loading: true, kept: false, old: true });
  expect(next.stateOf('path')).toMatchObject({ data: { now: 'rook' }, loading: true, kept: false, old: true });
});

test('every player has their own, and a visitor who is nobody yet leaves nothing', () => {
  visit().provide('player', { name: 'Alex' });
  visit({ player: 'p2' }).provide('player', { name: 'Sam' });
  visit({ player: 'new' }).provide('player', { name: null });
  expect(kept()).toEqual(['chess-coach.answer:player', 'chess-coach.answer:player@p2']);
  expect(visit().keptAnswer('player')?.data).toEqual({ name: 'Alex' });
  expect(visit({ player: 'p2' }).keptAnswer('player')?.data).toEqual({ name: 'Sam' });
  expect(visit({ player: 'p3' }).keptAnswer('player')).toBeNull();
});

test('an answer that comes when the page is about somebody else is kept for who it was asked for', async () => {
  const page = visit({ player: 'p2' });
  page.read('strength', async () => ({ elo: 900 }));
  page.becomePlayer('p3');
  await settled();
  expect(kept()).toEqual(['chess-coach.answer:strength@p2']);
});

test('another version of the app does not read them, and neither does tomorrow what is of today', () => {
  const page = visit();
  page.provide('brilliant', { today: null });
  page.provide('steps', [1]);
  expect(visit({ build: 'b' }).keptAnswer('steps')).toBeNull();
  const now = Date.now();
  jest.useFakeTimers({ now: now + 24 * 60 * 60 * 1000 });
  try {
    const tomorrow = visit();
    expect(tomorrow.keptAnswer('brilliant')).toBeNull();
    expect(tomorrow.keptAnswer('steps')?.data).toEqual([1]);
  } finally {
    jest.useRealTimers();
  }
});

test('only light answers are kept, and only the ones that do not change by themselves', () => {
  const page = visit();
  page.provide('game:g1', { id: 'g1' });
  page.provide('ai-games', { games: [] });
  page.provide('games:first', { games: 'x'.repeat(70_000) });
  expect(kept()).toEqual([]);
});

test('what somebody wrote into the storage, or a storage that is full, does no harm', () => {
  const page = visit();
  page.provide('path', {});
  window.localStorage.setItem('chess-coach.answer:path', '/_expo/static/js/web/index-a.js\n\n\n{"now":');
  expect(visit().keptAnswer('path')).toBeNull();
  const full = jest.spyOn(Object.getPrototypeOf(window.localStorage), 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  const next = visit();
  next.provide('path', { now: 'rook' });
  expect(next.peek('path')).toEqual({ now: 'rook' });
  full.mockRestore();
});

test('who was removed is forgotten, and after signing out nobody is kept and nothing more is written', async () => {
  visit({ player: 'p2' }).provide('path', { now: 'rook' });
  const page = visit();
  page.provide('path', { now: 'pawn' });
  page.keepOnlyOf([null]);
  expect(kept()).toEqual(['chess-coach.answer:path']);
  page.read('walks', async () => []);
  page.forgetAnswers();
  await settled();
  expect(kept()).toEqual([]);
});

test('what is read ahead says nothing when it fails, and is read again by whoever opens it', async () => {
  const page = visit();
  const load = jest.fn<Promise<string>, []>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('here');
  page.prefetch('game:g1', load);
  await settled();
  expect(page.stateOf('game:g1')).toEqual({ data: null, error: null, missing: false, loading: true });
  page.read('game:g1', load);
  await settled();
  expect(page.stateOf('game:g1')).toEqual({ data: 'here', error: null, missing: false, loading: false });
  page.prefetch('game:g1', load);
  expect(load).toHaveBeenCalledTimes(2);
});

test('who waits for a thing that is on its way gets that one', async () => {
  const page = visit();
  const load = jest.fn<Promise<string>, []>().mockResolvedValue('here');
  page.prefetch('walk:w1', load);
  await expect(page.readOnce('walk:w1', load)).resolves.toBe('here');
  await expect(page.readOnce('walk:w1', load)).resolves.toBe('here');
  expect(load).toHaveBeenCalledTimes(1);
  await expect(page.readOnce('walk:w2', () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
});
