import type { Begins, Choice, Choices } from './model';
import { freeBoard } from './model';
import { besideStanding, goneOn, leftAfter, standing } from './standing';
import { makeThread } from './threads';

const option = (label: string, begins?: Begins): Choice => ({ label, message: `${label}.`, detail: null, start: null, ...(begins ? { begins } : {}) });
const LOOK = option('Yes, show me', { kind: 'game', id: 'g1', ply: 68 });
const OLDER = option('Bring in the last 12 months', { kind: 'older', since: '2025-12-27' });
const CLUE = option('Give me a clue');
const news: Choices = { prompt: null, options: [LOOK, OLDER] };
const clue: Choices = { prompt: null, options: [CLUE], at: 'puzzle' };
const labels = (choices: Choices | null) => choices?.options.map(({ label }) => label) ?? null;

test('a look at the newest game is offered until it is answered, whatever is said of the puzzle in the meantime', () => {
  const both = besideStanding(news, clue);
  expect([labels(both), both?.at]).toEqual([['Yes, show me', 'Bring in the last 12 months', 'Give me a clue'], 'puzzle']);
  // The puzzle is solved, or it is said again how a try went.
  expect(standing(both)).toEqual(news);
  expect(labels(besideStanding(both, clue))).toEqual(labels(both));
  expect(besideStanding(news, null)).toBe(news);
});

test('what was offered for a puzzle goes with it, and so does something to do until the games are here', () => {
  expect(standing(clue)).toBeNull();
  expect(standing({ prompt: null, options: [option('A few puzzles while I wait', { kind: 'puzzles', request: { count: 5 } }), option('Play a game with me', { kind: 'play', opponent: 1 })] })).toBeNull();
  expect(besideStanding(clue, { ...clue, options: [option('Why does it work?')] })?.options).toHaveLength(1);
});

test('puzzles on what costs them most stand until they are pressed, and then nobody is led to the analysis any more', () => {
  const work = option('Give me puzzles on it', { kind: 'practise', request: { count: 10, pattern: 'missed_mate', source: 'mix' } });
  const analysis = option('Show me the analysis', { kind: 'analysis' });
  const costs: Choices = { prompt: null, options: [work, analysis] };
  expect(standing(costs)).toBe(costs);
  expect(labels(leftAfter(costs, analysis))).toEqual(['Give me puzzles on it']);
  expect(leftAfter(costs, work)).toBeNull();
  expect(labels(leftAfter({ prompt: null, options: [LOOK, work, OLDER] }, work))).toEqual(['Yes, show me', 'Bring in the last 12 months']);
});

test('another try at reading the games stands once beside what was offered, and each goes when it is pressed', () => {
  const again: Choices = { prompt: null, options: [option('Try again now', { kind: 'reading' })] };
  const all = besideStanding(besideStanding(news, again), again)!;
  expect(labels(all)).toEqual(['Yes, show me', 'Bring in the last 12 months', 'Try again now']);
  expect(labels(leftAfter(all, all.options.at(-1)!))).toEqual(['Yes, show me', 'Bring in the last 12 months']);
  expect(labels(leftAfter(all, LOOK))).toEqual(['Bring in the last 12 months', 'Try again now']);
});

test('a thread in which nothing goes stays the same one', () => {
  const thread = makeThread('t', 'teal', [freeBoard('b')], { choices: news });
  expect(goneOn(thread)).toBe(thread);
  expect(goneOn({ ...thread, choices: clue }).choices).toBeNull();
  const empty = { ...thread, choices: null };
  expect(goneOn(empty)).toBe(empty);
});

test('the newest game and older ones are two questions, and whose an account is only one', () => {
  expect(labels(leftAfter(besideStanding(news, clue), OLDER))).toEqual(['Yes, show me']);
  expect(labels(leftAfter(news, LOOK))).toEqual(['Bring in the last 12 months']);
  expect(leftAfter({ prompt: null, options: [LOOK] }, LOOK)).toBeNull();
  const mine = option('Yes, that is me', { kind: 'account', site: 'lichess', username: 'example_player' });
  expect(leftAfter({ prompt: null, options: [mine, option('No, that is somebody else', { kind: 'nothing' })] }, mine)).toBeNull();
});
