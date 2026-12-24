/** The two pages as they are drawn from what the server gives. */
import { renderToStaticMarkup } from 'react-dom/server';

import type { Encyclopedia as Book, Lesson, Note, Path, PathStep, WalkSummary } from '@/api/types';

import { provide } from '../resource';
import { visit } from '../drive/actions';
import { START_FEN } from '../store/model';
import { Encyclopedia } from './Encyclopedia';
import { Lessons } from './Lessons';

// Drawn once and to a text, so what is known already has to be there at once.
jest.mock('../resource', () => {
  const real = jest.requireActual<typeof import('../resource')>('../resource');
  return { ...real, useResource: (key: string | null) => ({ data: key && real.peek(key), error: null, missing: false, loading: false }) };
});

const note = (id: string, title: string, set = {}) => ({ id, topic: id.split('/')[0]!, title, about: `About ${title}.`, level: 'beginner', has_board: true, ...set }) as const;
const FORKS = note('tactics/fork', 'Forks');
const PAWN = note('first-steps/1-pawn', 'The pawn');
const ROOK = note('first-steps/2-rook', 'The rook');
const VIENNA = note('openings/vienna', 'The Vienna Game', { level: 'club' });
const book = {
  count: 4,
  topics: [
    { id: 'first-steps', title: 'From the very beginning', about: 'Short lessons.', notes: [PAWN, ROOK] },
    { id: 'tactics', title: 'Tactics', about: 'How pieces win.', notes: [FORKS] },
    { id: 'openings', title: 'Openings', about: 'Ideas.', notes: [VIENNA] },
    { id: 'endgames', title: 'Endgames', about: 'Endings.', notes: [] },
  ],
} as unknown as Book;
const step = { id: 'forks', title: 'Forks, yours and theirs', can: 'See a fork.', minutes: 10, state: 'open', skipped: false, why: '9 of your last 44 games had one.', progress: null, next: 0, board: null, notes: [{ id: FORKS.id, title: 'Forks' }], do: [{ kind: 'puzzles', label: '8 puzzles: Fork', done: false, start: { count: 8 } }] } as unknown as PathStep;
const path = { kind: 'path', title: 'What costs you most, first', says: '', now: 'forks', taught: [PAWN.id], steps: [step] } as unknown as Path;
const walk = { id: 'w1', title: 'The pawn', note: PAWN.id, opening: null, side: 'white', parts: [], part: null, step: 1, steps: 4, status: 'done', board: null } as unknown as WalkSummary;

const page = (what: 'lessons' | 'encyclopedia', at: string | null = null) => {
  visit(what, at);
  return renderToStaticMarkup(what === 'lessons' ? <Lessons /> : <Encyclopedia />);
};

beforeEach(() => {
  provide('encyclopedia', book);
  provide('walks', [walk]);
  provide('lessons', []);
  provide('path', path);
  provide('progress', { lessons: { due: [] } });
  provide('player', { level: { name: 'beginner' } });
  provide('games:newest', { games: [] });
});

test('the page of lessons begins with one thing to do, its reason and one button', () => {
  const html = page('lessons');
  expect(html).toContain('Next: forks, yours and theirs.');
  expect(html).toContain('9 of your last 44 games had one. It takes about 10 minutes.');
  expect(html.match(/btn ink/g)).toHaveLength(1);
  expect(html).toContain('aria-label="The pawn, done"');
  expect(html).toContain('aria-label="The rook, next"');
});

test('for somebody new the pieces are the beginning of the path, and stand there once', () => {
  const lesson = { ...step, id: 'rook', title: 'Move a rook', do: [{ kind: 'walk', label: 'The lesson: The rook', done: false, start: { note: ROOK.id, how: 'together' } }] };
  provide('path', { ...path, level: 'new', title: 'From nothing to a whole game', now: 'rook', steps: [lesson, step] });
  const html = page('lessons');
  expect(html).not.toContain('From the very beginning');
  expect(html.match(/aria-label="The six pieces"/g)).toHaveLength(1);
  expect(html).toContain('aria-label="The rook, next"');
  expect(html.match(/Move a rook|move a rook/g)).toHaveLength(1);
  // What follows them is there as well.
  expect(html).toContain('<b>Forks, yours and theirs</b>');
});

test('the whole path is there at one look, with what is known, what is next and how long each takes', () => {
  const more = (id: string, title: string, set = {}) => ({ ...step, id, title, ...set });
  provide('path', { ...path, now: 'forks', steps: [more('loose', 'Nothing left loose', { state: 'known' }), step, ...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => more(id, `Step ${id}`, { minutes: 15 }))] });
  const html = page('lessons');
  expect(html).toContain('1 of 8 known');
  expect(html).toMatch(/<b>Nothing left loose<\/b><small[^>]*>Known<\/small>/);
  expect(html).toMatch(/<b>Forks, yours and theirs<\/b><small[^>]*>Next, 10 min<\/small>/);
  expect(html.match(/>15 min</g)).toHaveLength(6);
  expect(html).toContain('class="came right"');
});

test('a step of the path says why, what there is to do and what to read', () => {
  const html = page('lessons', 'step:forks');
  for (const words of ['See a fork.', 'Why this', '8 puzzles: Fork', 'Read about it', 'About Forks.', 'Skip this']) expect(html).toContain(words);
  expect(page('lessons', 'step:gone')).toContain('no longer on your path');
});

test('a lesson has its lines with what is known of each', () => {
  const lines = [{ id: 'a', name: 'Main line', moves: [], drills: 2, last_mistakes: 0 }, { id: 'b', name: 'If they take', moves: [], drills: 0, last_mistakes: null }];
  provide('lesson:l1', { id: 'l1', title: 'Vienna Gambit for White', side: 'white', opening: { name: 'Vienna Game: Vienna Gambit', eco: 'C29' }, intro: 'It opens the game.', lines, your_record: null, puzzle_set_id: null, links: [] } as unknown as Lesson);
  const html = page('lessons', 'l1');
  for (const words of ['Vienna Gambit for White', 'Play the next line', 'Known', 'New', 'Look it up']) expect(html).toContain(words);
  expect(html).not.toContain('Its puzzles');
});

test('the encyclopedia asks for everyday words, and a topic says which notes are above the player', () => {
  expect(page('encyclopedia')).toContain('4 notes on the game.');
  expect(page('encyclopedia', '?castle')).toContain('value="castle"');
  const html = page('encyclopedia', 'openings');
  expect(html).toContain('The Vienna Game');
  expect(html).toContain('<span class="end">Club</span>');
});

test('a note without a board is not taught on one, and says what goes with it', () => {
  const whole = (set: Partial<Note>) => ({ ...FORKS, text: 'One.\nTwo.', practise: null, boards: [], game: null, opening: null, related: [VIENNA], puzzles: [{ title: 'Fork', theme: 'fork', opening: null, count: 798143 }], lessons: [], ...set }) as unknown as Note;
  provide(`note:${FORKS.id}`, whole({ has_board: false }));
  const plain = page('encyclopedia', FORKS.id);
  expect(plain).not.toContain('Teach me this');
  for (const words of ['<p>One.</p><p>Two.</p>', 'Goes with it', '798,143', 'Everything', '>Tactics</button>']) expect(plain).toContain(words);
  provide(`note:${FORKS.id}`, whole({ boards: [{ start_fen: START_FEN, moves: [], orientation: 'white', verdict: null, answer: null, name: null, question: null, text: '' }] }));
  expect(page('encyclopedia', FORKS.id)).toContain('Teach me this');
});
