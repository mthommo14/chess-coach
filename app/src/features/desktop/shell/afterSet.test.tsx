/** What a player meets once the last puzzle of a set is solved: the light button, Enter and the first answer in the talk. */
import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';
import fixtures from '../../../../dev/fixtures/puzzles.json';

import { act } from 'react';

import type { Path, Puzzle, PuzzleSet, TrainingOptions } from '@/api/types';
import { ATTEMPTS_KEY } from '@/features/puzzle/attemptQueue';
import { writeJson } from '@/lib/storage';

import { Coach } from '../coach/Coach';
import { Composer } from '../coach/Composer';
import { newThread } from '../drive/actions';
import { Drivers } from '../drive/Drivers';
import { tellWords } from '../drive/walks';
import { invalidate, provide } from '../resource';
import { move } from '../store/moves';
import { actOnPuzzle, sessionOf, setBoard, setLoaded } from '../store/subjects';
import { newId, workspace } from '../store/workspace';
import { usePageKeys, type KeyActs } from './pageKeys';
import { Pill } from './Pill';

const PUZZLES = fixtures as unknown as Puzzle[];
const FORK = PUZZLES.find((one) => one.id === 'mine:143211223344:21:missed_chance')!;
const OTHER = PUZZLES.find((one) => one.id === 'lichess:01K7p')!;
const SOLVED = { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } as const;

const mixed = (theme: string, label: string) => ({ kind: 'puzzles', label, done: false, start: { count: 8, theme, mixed: true, title: 'Pins and skewers', go_on: true } });
/** A step with a set on pins and one on skewers. The puzzle on the board is the last that the pins need. */
const pathWith = (next: number) => ({ now: 'pins', steps: [{ id: 'pins', title: 'Pins and skewers', next, do: [mixed('pin', '8 mixed puzzles'), mixed('skewer', '8 more mixed puzzles')] }] }) as unknown as Path;
const [PINS, SKEWERS] = ['Next: 8 mixed puzzles', 'Next: 8 more mixed puzzles'];
const TRAINING = { patterns: [], again: { due: 0, first: null, after_days: 1 } } as unknown as TrainingOptions;

interface Asked {
  readonly what: string;
  readonly body: { readonly theme?: string } | null;
  /** The server answers with this. */
  readonly gets: (answer: unknown, status?: number) => void;
}
let asked: Asked[];
let away: boolean;
/** Answers by itself, where nothing is held back. */
let server: ((what: string) => readonly [answer: unknown, status?: number]) | null;
const answerOf = (answer: unknown, status: number) => ({ ok: status < 400, status, headers: new Headers({ 'X-Chess-Build': 'b' }), json: async () => answer, text: async () => JSON.stringify(answer) }) as unknown as Response;

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
/** Lets everything that was answered be read. */
const settled = () => pass(20);
/** So long a set that is over waits for its next thing. */
const LIMIT = 5000;
const open = (what: string) => asked.filter((one) => one.what === what);
async function answer(what: string, with_: unknown, status = 200) {
  const waits = open(what);
  expect(waits).not.toEqual([]);
  asked = asked.filter((one) => one.what !== what);
  for (const one of waits) one.gets(with_, status);
  await settled();
}

/** With `sheet` the whole talk is there, and otherwise only what stands at its foot. */
function Table({ sheet = false }: { readonly sheet?: boolean }) {
  usePageKeys({} as KeyActs);
  return (
    <>
      <Drivers beside={null} />
      <Pill phone={false} room={1200} boarded away={false} heard raised={false} onAsk={null} />
      {sheet ? <Coach title="Forks" lies={{ hold: 'table', side: 'r', away: false, up: false, onUp: () => undefined, typing: false, scored: true, moves: false, onMoves: () => undefined }} /> : <Composer talk phone={false} />}
    </>
  );
}

let page: Drawn;
beforeAll(() => {
  // The listeners of jsdom take only jsdom's own.
  globalThis.AbortController = window.AbortController;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = () => null;
  window.visualViewport = Object.assign(new EventTarget(), { scale: 1, height: 900, offsetTop: 0 }) as unknown as VisualViewport;
});
beforeEach(async () => {
  jest.useFakeTimers();
  await writeJson(ATTEMPTS_KEY, []);
  [asked, away, server] = [[], false, null];
  globalThis.fetch = ((url: string, init?: RequestInit) =>
    away
      ? Promise.reject(new TypeError('Failed to fetch'))
      : new Promise<Response>((done) => {
          const what = new URL(url, 'http://localhost').pathname.replace('/api/', '');
          const gets: Asked['gets'] = (one, status = 200) => done(answerOf(one, status));
          if (server) gets(...server(what));
          else asked.push({ what, body: init?.body ? JSON.parse(String(init.body)) : null, gets });
        })) as typeof fetch;
});
// What a request holds back would hold back the next test as well.
afterEach(async () => {
  away = true;
  for (const one of asked) one.gets({ error: { code: 'internal', message: 'The end.' } }, 500);
  await settled();
  page.end();
  jest.useRealTimers();
});

/** The server takes every result that waits, one after another. */
async function takesAll() {
  while (open('attempts').length > 0) await answer('attempts', { ok: true });
}

const light = () => [...page.box.querySelectorAll('.pill .ink')].map((one) => one.getAttribute('aria-label'));
/** What can be pressed in the talk. */
const talk = () => [...page.box.querySelectorAll('.answers:not(.gone) .opt')].map((one) => one.textContent);
const button = (words: string) => [...page.box.querySelectorAll<HTMLElement>('.pill button')].find((one) => one.textContent?.startsWith(words));

/** The page as it is before the last move of the last puzzle, with a set of so many. */
async function before(puzzles: readonly Puzzle[]) {
  const set = { id: newId(), title: 'Pins and skewers', count: puzzles.length, attempted: 0, puzzles } as unknown as PuzzleSet;
  const results = Object.fromEntries(puzzles.slice(0, -1).map(({ id }) => [id, SOLVED]));
  provide(`set:${set.id}`, set);
  provide('path', pathWith(0));
  provide('sets:training', TRAINING);
  const opened = actOnPuzzle(setLoaded(setBoard(workspace.onShow().id, set.id), set, { version: 1, results }, 0), { type: 'lead_in_played', now: 0 });
  const last = FORK.solution.length - 1;
  workspace.change(() => FORK.solution.slice(0, last).reduce((board, one, at) => (at % 2 === 0 ? move(board, one.uci, 0) : actOnPuzzle(board, { type: 'auto_move_played', now: 0 })), opened));
  page = draw(<Table />);
  await settled();
  return () => doing(() => workspace.change((board) => move(board, FORK.solution[last]!.uci, 0)));
}

/** Nothing leads on yet, neither to the step that was just finished nor to any other. */
function leadsNowhere() {
  expect(light()).toEqual([]);
  expect(talk().filter((words) => words?.startsWith('Next'))).toEqual([]);
  press('Enter');
  expect(open('training-sets')).toEqual([]);
}

async function starts(theme: string) {
  press('Enter');
  await settled();
  expect(open('training-sets').map(({ body }) => body?.theme)).toEqual([theme]);
  await answer('training-sets', { error: { code: 'internal', message: 'Not now.' } }, 500);
}

test.each([
  ['of one puzzle', [FORK]],
  ['of two', [OTHER, FORK]],
])('after a set %s nothing leads on before the last puzzle counts, and then everything leads to the same', async (_, puzzles) => {
  const solve = await before(puzzles);
  const over = puzzles.length > 1;
  // A game has been read, and what the server says to that is from before the last puzzle.
  doing(() => invalidate('path'));
  await settled();
  solve();
  if (over) press('Enter');
  leadsNowhere();
  await answer('path', pathWith(0));
  leadsNowhere();

  await answer('attempts', { ok: true });
  leadsNowhere();
  if (over) expect(talk()).toEqual([]);
  // One result, and each is asked for once.
  expect(['path', 'training-options'].map((what) => open(what).length)).toEqual([1, 1]);
  await answer('path', pathWith(1));
  leadsNowhere();
  await answer('training-options', TRAINING);
  expect(light()).toEqual([SKEWERS]);
  if (over) expect(talk()[0]).toBe(SKEWERS);
  await starts('skewer');

  // Read once more for another reason: it stays, and does what it says, until the new answer is here.
  doing(() => ['path', 'sets:training'].forEach((kind) => invalidate(kind)));
  await settled();
  expect(light()).toEqual([SKEWERS]);
  if (over) expect(talk()[0]).toBe(SKEWERS);
  await starts('skewer');
  await answer('training-options', { ...TRAINING, again: { due: 2, first: { puzzle_id: 'lichess:old' }, after_days: 1 } });
  await answer('path', pathWith(1));
  expect(light()).toEqual(['Next: two that come back today']);
  if (over) expect(talk()[0]).toBe('Next: two that come back today');
});

test('a game that is read while the last answer is on its way does not bring back what was next before it', async () => {
  const solve = await before([FORK]);
  solve();
  await settled();
  doing(() => ['path', 'sets:training'].forEach((kind) => invalidate(kind)));
  await settled();
  await answer('path', pathWith(0));
  await answer('training-options', TRAINING);
  leadsNowhere();
  await answer('attempts', { ok: true });
  leadsNowhere();
  await answer('path', pathWith(1));
  await answer('training-options', TRAINING);
  expect(light()).toEqual([SKEWERS]);
});

test.each([
  ['one result', 0],
  ['eight results', 7],
])('with %s waiting for a server that does not answer, what was known before leads on after some seconds', async (_, more) => {
  const attempt = { set_id: 'before', result: 'solved', first_try: true, mistakes: 0, hints: 0, ms: 1000 };
  await writeJson(ATTEMPTS_KEY, Array.from({ length: more }, (__, at) => ({ id: `att_${at}`, attempt: { ...attempt, puzzle_id: `p${at}` } })));
  const solve = await before([OTHER, FORK]);
  // What was left from the last visit has long been waited for.
  await pass(LIMIT);
  solve();
  press('Enter');
  await pass(LIMIT - 100);
  leadsNowhere();
  await pass(100);
  expect([light(), talk()[0]]).toEqual([[PINS], PINS]);
  await starts('pin');

  // It stays until the new answer is here, however late that is.
  await takesAll();
  expect([light(), talk()[0]]).toEqual([[PINS], PINS]);
  await answer('training-options', TRAINING);
  expect([light(), talk()[0]]).toEqual([[PINS], PINS]);
  await answer('path', pathWith(1));
  expect([light(), talk()[0]]).toEqual([[SKEWERS], SKEWERS]);
});

test('when the server counts the last puzzle and does not say what is next, what was known before leads on as well', async () => {
  const solve = await before([FORK]);
  solve();
  await pass(3000);
  await answer('attempts', { ok: true });
  await answer('training-options', TRAINING);
  leadsNowhere();
  // From the last answer on, and not from when it was counted.
  await pass(LIMIT - 3000);
  expect(light()).toEqual([PINS]);
  await answer('path', pathWith(1));
  expect(light()).toEqual([SKEWERS]);
});

test('with the server away what was known before leads on, and what is right does once it is back', async () => {
  const solve = await before([OTHER, FORK]);
  away = true;
  solve();
  press('Enter');
  await settled();
  expect([light(), talk()[0]]).toEqual([[PINS], PINS]);
  expect(button('Once more')).toBeDefined();

  away = false;
  doing(() => window.dispatchEvent(new Event('online')));
  await settled();
  expect([light(), talk()[0]]).toEqual([[PINS], PINS]);
  await answer('attempts', { ok: true });
  await answer('path', pathWith(1));
  await answer('training-options', TRAINING);
  expect([light(), talk()[0]]).toEqual([[SKEWERS], SKEWERS]);
});

test.each([
  ['when the browser is online again', [FORK], () => window.dispatchEvent(new Event('online'))],
  ['when the coach looks at how the set went', [OTHER, FORK], () => press('Enter')],
])('an answer that the server could not take counts %s, and what is next follows', async (_, puzzles, again) => {
  const solve = await before(puzzles);
  let [works, counted] = [false, false];
  server = (what) => {
    if (what === 'attempts' && works) counted = true;
    if (what === 'attempts' && counted) return [{ ok: true }];
    if (what === 'path') return [pathWith(counted ? 1 : 0)];
    return what === 'training-options' ? [TRAINING] : [{ error: { code: 'internal', message: 'Something broke.' } }, 500];
  };
  solve();
  await settled();
  expect(light()).toEqual([puzzles.length > 1 ? 'See how it went' : PINS]);
  works = true;
  doing(again);
  await settled();
  expect(light()).toEqual([SKEWERS]);
});

test('a set that was made in the thread can be started before the server has said anything', async () => {
  const solve = await before([FORK]);
  doing(() => workspace.update((space) => ({ ...space, threads: space.threads.map((thread) => (thread.id === space.active ? { ...thread, boards: [...thread.boards, setBoard('made', 'made', 'Three more')] } : thread)) })));
  solve();
  expect(light()).toEqual(['Start them']);
  press('Enter');
  expect(workspace.onShow().id).toBe('made');
});

test('a puzzle that comes back the next day is begun where nobody has said how it goes', async () => {
  // The answer was shown last evening, the coach said a word about it, and the page is still open there.
  const [evening, back] = ['evening', 'back'].map((id) => ({ id, title: 'Forks', count: 1, attempted: 0, puzzles: [FORK] }) as unknown as PuzzleSet);
  const shown = { result: 'failed', firstTry: false, mistakes: 0, hints: 0, revealed: true, at: Date.now() - 86_400_000 } as const;
  provide('set:evening', evening);
  provide('path', pathWith(0));
  provide('sets:training', { ...TRAINING, again: { due: 1, first: { puzzle_id: FORK.id }, after_days: 1 } });
  newThread();
  workspace.change((board) => setLoaded(setBoard(board.id, 'evening'), evening!, { version: 1, results: { [FORK.id]: shown } }, 0));
  tellWords(workspace.active().id, `${FORK.explanation} Look at it once more before you go on.`);
  page = draw(<Table sheet />);
  await settled();
  const words = () => page.box.querySelector('.talk')!.textContent;
  expect(words()).toContain(FORK.explanation);

  expect(light()).toEqual(['Next: one that comes back today']);
  press('Enter');
  await settled();
  expect(open('training-sets').map(({ body }) => body)).toEqual([{ count: 1, again: true }]);
  await answer('training-sets', { id: 'back', title: 'Puzzles that come back' });
  await answer('puzzle-sets/back', back);
  await pass(2000);
  expect(sessionOf(workspace.onShow())).toMatchObject({ set: { id: 'back' }, puzzle: { phase: 'solving', puzzle: { id: FORK.id } } });
  expect(words()).not.toContain(FORK.explanation);
});
