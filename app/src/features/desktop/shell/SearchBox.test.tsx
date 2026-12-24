import { act } from 'react';

import type { EncyclopediaFound, GameSummary } from '@/api/types';

import { doing, draw, press, write, type Drawn } from '../../../../dev/fake-page';

import type { Goal } from './find';
import { SearchBox, type Searches } from './SearchBox';

const opening = (name: string): EncyclopediaFound['openings'][number] => ({ name, eco: 'C25', moves: [{ uci: 'e2e4', san: 'e4' }] });
const VIENNA = opening('Vienna Game');
const LONDON = opening('London System');
const KNOWN = { threads: [], places: [{ view: 'puzzles', label: 'Puzzles' }], sets: [], lessons: [], walks: [], notes: [], last: null, fetches: false, dark: false, sounds: true, game: false } as const;

/** A server that answers when it is told to. It has no games. */
function slowServer() {
  const asked: { readonly words: string; readonly answer: (...openings: EncyclopediaFound['openings']) => Promise<void> }[] = [];
  const library = (words: string) =>
    new Promise<EncyclopediaFound>((resolve) => asked.push({ words, answer: (...openings) => act(async () => resolve({ openings, notes: [] })) }));
  const games = async (): Promise<readonly GameSummary[]> => [];
  return { asked, searches: { games, library } };
}
/** Longer than the page waits after the last letter. */
const pause = () => act(async () => void (await jest.advanceTimersByTimeAsync(200)));

let page: Drawn;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

function open(games?: Searches['games']) {
  const server = slowServer();
  const went: Goal[] = [];
  page = draw(<SearchBox known={KNOWN} searches={{ ...server.searches, ...(games ? { games } : {}) }} onGo={(goal) => went.push(goal)} onClose={() => undefined} />);
  const field = page.box.querySelector('input')!;
  const rows = () => [...page.box.querySelectorAll('[role=option]')].map((row) => row.querySelector('b')!.textContent);
  const click = (title: string) => doing(() => [...page.box.querySelectorAll<HTMLElement>('[role=option]')].find((row) => row.textContent!.includes(title))!.click());
  return { ...server, went, field, rows, click };
}

test('Enter after new words waits for their answer, and never takes a row of the words before', async () => {
  const { asked, went, field, rows } = open();
  write(field, 'vienna');
  await pause();
  await asked[0]!.answer(VIENNA);
  expect(rows()[0]).toBe('Teach me the Vienna Game');

  write(field, 'london');
  // The list has not jumped: the answer before is still in it.
  expect(rows()[0]).toBe('Teach me the Vienna Game');
  press('Enter');
  expect(went).toEqual([]);
  await pause();
  expect(asked[1]!.words).toBe('london');
  expect(went).toEqual([]);
  await asked[1]!.answer(LONDON);
  expect(went).toEqual([{ do: 'teach', opening: LONDON }]);
});

test('an Enter that waits is taken when the games have been looked through as well, and not at the first answer', async () => {
  const game = { id: 'g1', outcome: 'won', opponent: 'Sam', opening: 'Vienna Game', ended_at: '2026-11-12T03:00:00Z' } as GameSummary;
  const looked: ((...games: GameSummary[]) => Promise<void>)[] = [];
  const games = () => new Promise<readonly GameSummary[]>((resolve) => looked.push((...found) => act(async () => resolve(found))));
  const { asked, went, field } = open(games);
  write(field, 'vienna');
  await pause();
  await asked[0]!.answer(VIENNA);
  await looked[0]!();

  write(field, 'sam');
  press('Enter');
  await pause();
  // The library knows nothing by that name, and the games are still being looked through.
  await asked[1]!.answer();
  expect(went).toEqual([]);
  await looked[1]!(game);
  expect(went).toEqual([{ do: 'game', game }]);
});

test('a press on a row does what the row says, also while it is still of the words before', async () => {
  const { asked, went, field, rows, click } = open();
  write(field, 'vienna');
  await pause();
  await asked[0]!.answer(VIENNA);

  write(field, 'vien');
  expect(rows()).toEqual(['Teach me the Vienna Game', 'Play the Vienna Game against Stockfish', 'Ask the coach: vien']);
  click('Teach me the Vienna Game');
  expect(went).toEqual([{ do: 'teach', opening: VIENNA }]);
});

test('Enter on a row that was chosen with the arrows does what that row says, and takes no other when the answer comes', async () => {
  const { asked, went, field } = open();
  write(field, 'vienna');
  await pause();
  await asked[0]!.answer(VIENNA);

  write(field, 'london');
  press('ArrowDown');
  press('Enter');
  expect(went).toEqual([{ do: 'play', opening: VIENNA }]);
  await pause();
  await asked[1]!.answer(LONDON);
  expect(went).toEqual([{ do: 'play', opening: VIENNA }]);
});

test('what the page finds itself is taken at once, while the answer before is still listed', async () => {
  const { asked, went, field } = open();
  write(field, 'vienna');
  await pause();
  await asked[0]!.answer(VIENNA);
  write(field, 'puzz');
  press('Enter');
  expect(went).toEqual([{ do: 'visit', view: 'puzzles' }]);
});

test('Enter on a name that only the server knows waits for it, and sends no single word to the coach by accident', async () => {
  const { asked, went, field } = open();
  write(field, 'london');
  press('Enter');
  expect(went).toEqual([]);
  await pause();
  await asked[0]!.answer(LONDON);
  expect(went).toEqual([{ do: 'teach', opening: LONDON }]);
});

test('what nobody knows goes to the coach once that is certain, and a question at once', async () => {
  const { asked, went, field } = open();
  write(field, 'zugzwangs');
  press('Enter');
  await pause();
  expect(went).toEqual([]);
  await asked[0]!.answer();
  expect(went).toEqual([{ do: 'ask', words: 'zugzwangs' }]);
  write(field, 'what is that?');
  press('Enter');
  expect(went[1]).toEqual({ do: 'ask', words: 'what is that?' });
});

test('the rest of a kind is listed in the same place when it is asked for, and the window stays', () => {
  const { went, field, rows, click } = open();
  write(field, 'puzzles');
  const before = rows();
  const more = before.findIndex((row) => /^\d+ more$/.test(row!));
  expect(more).toBeGreaterThan(0);
  click(before[more]!);
  expect(went).toEqual([]);
  expect(rows().slice(0, more)).toEqual(before.slice(0, more));
  expect(rows().length).toBeGreaterThan(before.length);
  expect(rows().some((row) => / more$/.test(row!))).toBe(false);
  // Enter goes on from where the hand was.
  expect(page.box.querySelector('[aria-selected=true]')!.id).toBe(`found-${more}`);
  // Other words begin with two of each again.
  write(field, 'puzzle');
  expect(rows().some((row) => / more$/.test(row!))).toBe(true);
});

test('Enter takes the row of the words that are typed, and typing on forgets an Enter that waited', async () => {
  const { asked, went, field } = open();
  write(field, 'vienna');
  await pause();
  await asked[0]!.answer(VIENNA);
  write(field, 'london');
  press('Enter');
  write(field, 'london s');
  await pause();
  await asked[1]!.answer(LONDON);
  expect(went).toEqual([]);
  press('Enter', { repeat: true });
  expect(went).toEqual([]);
  press('Enter');
  expect(went).toEqual([{ do: 'teach', opening: LONDON }]);
});
