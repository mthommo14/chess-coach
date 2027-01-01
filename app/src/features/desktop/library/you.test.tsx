/** The page about the player as it is drawn from what the server gives. */
import { renderToStaticMarkup } from 'react-dom/server';

import { setSite } from '@/api/site';
import type { Kept, MyAccount, PlayerDetails } from '@/api/types';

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
  games: 412, analysed_games: 230, games_of_kind: 400, analysed_of_kind: 20, games_asked: 20, fetched_at: null, saved: { puzzle_sets: 2, attempts: 0, chats: 0, lessons: 0, notes: 0 }, job: null,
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

describe('on the hosted copy', () => {
  const account: MyAccount = { email: 'alex@example.com', owner: false, link_asked: true, session_ends: '2027-01-26T03:15:00Z', sessions: 2, link_from: null };
  const linked = { ...player, since: '2026-09-27', time_zone: 'Australia/Perth' } as PlayerDetails;
  const second = { ...linked, id: 'friend', username: 'example_friend', name: 'Sam' };
  beforeEach(() => {
    setSite({ hosted: true, access: 'in', players: [linked], account });
    provide('player', linked);
    provide('account', account);
  });
  afterEach(() => setSite({ hosted: false, access: 'in', players: null, account: null }));

  it('has the account in the place of who plays here', () => {
    const html = page('account');
    expect(page('players')).toBe(html);
    for (const words of ['alex@example.com', 'On this device until 26 January 2027', 'You are signed in on one', 'Your Chess.com account', '412 games', 'From 27 September 2026 on', 'Bring in older ones', 'Unlink this one first', 'Delete my account', 'What I keep about you']) expect(html).toContain(words);
    for (const words of ['Who plays here', 'Add a player', 'Remove']) expect(html).not.toContain(words);
  });

  it('offers no older games where there can be none', () => {
    provide('player', { ...linked, since: '2007-01-01' });
    expect(page('account')).toContain('All there are');
    expect(page('account')).not.toContain('Bring in older ones');
  });

  it('has the way to more games while there are any', () => {
    for (const words of ['20 rapid games looked at', 'Look at more']) expect(page('account')).toContain(words);
    for (const done of [{ games_asked: 100, analysed_of_kind: 100 }, { since: '2007-01-01', games_of_kind: 12, analysed_of_kind: 12 }]) {
      provide('player', { ...linked, ...done });
      expect(page('account')).not.toContain('Look at more');
    }
  });

  it('says when another account can be linked', () => {
    provide('account', { ...account, sessions: 1, link_from: '2099-01-14T03:15:00Z' });
    expect(page('account')).toContain('You can link one on 14 January');
    expect(page('account')).not.toContain('Other devices');
    provide('player', { ...linked, site: null, username: '', games: 0 });
    expect(page('account')).toContain('You can link another one on 14 January.');
    expect(page('account')).not.toContain('Find my games');
  });

  it('asks for the account of who has none', () => {
    provide('player', { ...linked, site: null, username: '', games: 0 });
    expect(page('account')).toContain('Find my games');
    // It is asked for in one place.
    expect(page()).not.toContain('Find my games');
  });

  it('takes nothing away from the owner, whose games are fetched at home, and has the way to the others there', () => {
    setSite({ hosted: true, access: 'in', players: [linked, second], account: { ...account, owner: true } });
    provide('account', { ...account, owner: true });
    provide('player', { ...linked, added_here: false });
    const html = page('account');
    for (const words of ['example_player', 'Who plays here', 'Here now', 'Sam']) expect(html).toContain(words);
    for (const words of ['Look for new games', 'Unlink', 'Delete my account', 'Bring in older ones']) expect(html).not.toContain(words);
    expect(page()).toContain('How well you play');
    expect(page()).not.toContain('What I call you');
  });
});

test('at home there is who plays here, and no account', () => {
  provide('players:removed', { players: [{ ...player, id: 'gone', name: 'Kim' }] });
  setSite({ hosted: false, access: 'in', players: [player, { ...player, id: 'friend', name: 'Sam' }] });
  const html = page('players');
  setSite({ hosted: false, access: 'in', players: null });
  provide('players:removed', { players: [] });
  expect(html).toContain('Who plays here</span><small>2</small>');
  for (const words of ['Alex', 'Here now', 'Sam', 'Add a player', 'Bring back']) expect(html).toContain(words);
  expect(html).not.toContain('Delete my account');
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
