/** The page about the player as it is drawn from what the server gives. */
import { renderToStaticMarkup } from 'react-dom/server';

import { setSite } from '@/api/site';
import type { Kept, PlayerDetails } from '@/api/types';

import { visit } from '../drive/actions';
import { provide } from '../resource';
import { You } from './You';

// Drawn once and to a text, so what is known already has to be there at once.
jest.mock('../resource', () => {
  const real = jest.requireActual<typeof import('../resource')>('../resource');
  return { ...real, useResource: (key: string | null) => ({ data: key && real.peek(key), error: null, missing: false, loading: false }) };
});

const player = {
  id: 'main', site: 'chess.com', username: 'example_player', name: 'Alex', time_class: 'rapid', added_here: true,
  level: { name: 'club', source: 'rating', rating: 1134, by_rating: 'club' }, rating: { site: 'chess.com', time_class: 'rapid', value: 1134 },
  games: 412, analysed_games: 230, fetched_at: null, saved: { puzzle_sets: 2, attempts: 0, chats: 0, lessons: 0, notes: 0 }, job: null,
} as unknown as PlayerDetails;
const NOTHING: Kept = { plan: null, notes: [] };

const page = (at: string | null = null) => {
  visit('you', at);
  return renderToStaticMarkup(<You />);
};

beforeEach(() => {
  provide('player', player);
  provide('kept', NOTHING);
});

test('who somebody is can be put right where it is said', () => {
  const html = page();
  for (const words of ['Club level, from your rapid rating of 1134 on Chess.com.', 'example_player on Chess.com', 'Look for new games', 'The games that count', 'How well you play', 'What I call you']) expect(html).toContain(words);
  // Other pages send somebody here to change something, and that is the same place.
  expect(page('change')).toBe(html);
  expect(html).not.toContain('Remove');
});

test('what the app is stands at the end, and is not there before what comes over it', () => {
  provide('player', null);
  const waiting = page();
  expect(waiting).toContain('Loading what I know about you');
  expect(waiting).not.toContain('About ChessBrain');
  provide('player', player);
  expect(page()).toMatch(/About ChessBrain and its licences<\/a><\/p><\/div>/);
});

test('without an account the page asks for one', () => {
  provide('player', { ...player, site: null, username: '' });
  const html = page();
  expect(html).toContain('Find my games');
  expect(html).not.toContain('Look for new games');
});

test('beside the way out of the hosted copy stands whose games are here, or that somebody is signed in', () => {
  setSite({ hosted: true, access: 'in', players: null });
  expect(page()).toContain('example_player on Chess.com');
  provide('player', { ...player, site: null, username: '' });
  const html = page();
  setSite({ hosted: false, access: 'in', players: null });
  for (const words of ['You are signed in', 'Sign out']) expect(html).toContain(words);
  expect(html).not.toContain('No account');
});

test('the hosted copy has the way to a second player, and nothing there that only the computer at home can do', () => {
  const second = { ...player, id: 'friend', username: 'example_friend', name: 'Sam', added_here: false };
  provide('player', { ...player, added_here: false });
  provide('players:removed', { players: [{ ...second, id: 'gone', name: 'Kim' }] });
  setSite({ hosted: true, access: 'in', players: [player] });
  const alone = page();
  setSite({ hosted: true, access: 'in', players: [player, second] });
  const [contents, there] = [page(), page('players')];
  setSite({ hosted: false, access: 'in', players: [player, second] });
  const home = page('players');
  setSite({ hosted: false, access: 'in', players: null });
  provide('players:removed', { players: [] });
  expect(alone).not.toContain('Who plays here');
  expect(contents).toContain('Who plays here</span><small>2</small>');
  for (const words of ['Alex', 'Here now', 'Sam']) expect(there).toContain(words);
  for (const words of ['Add a player', 'Bring back']) {
    expect(there).not.toContain(words);
    expect(home).toContain(words);
  }
});

test('what the coach keeps in mind is there in full, with today in the plan, and says how to change it', () => {
  expect(page('mind')).toContain('Nothing yet.');
  const note = { id: 'n1', kind: 'goal', text: 'You want to reach 1300 rapid', created_at: '2026-12-20T10:00:00Z' } as const;
  const plan = { id: 'p1', title: 'A quiet week', repeats: false, today: '2026-12-24', created_at: '2026-12-20T10:00:00Z', days: [{ on: '2026-12-23', what: 'Ten puzzles' }, { on: '2026-12-24', what: 'Rest' }] };
  provide('kept', { plan, notes: [note] } satisfies Kept);
  const html = page('mind');
  for (const words of ['tell me in the box below', 'Your goal', 'You want to reach 1300 rapid', 'A quiet week', 'Wednesday 23 December', '<li aria-current="date"><b>Today</b><span>Rest</span></li>']) expect(html).toContain(words);
  expect(html.match(/aria-label="Forget/g)).toHaveLength(2);
  // The contents say that there is something.
  expect(html).toContain('What I keep in mind</span><small>2</small>');
});

test('taking somebody away stands apart, says what goes with them, and is only there for who was added here', () => {
  const html = page('players');
  expect(html).toMatch(/class="apart".*Remove Alex.*412 games and 2 puzzle sets/);
  provide('player', { ...player, added_here: false });
  expect(page('players')).not.toContain('Remove');
});
