import type { Account } from '@/api/types';

import { NOT_RUNNING } from '../../coach/trouble';
import { factsOf, found, hasPlayed, linkTrouble, nameTrouble, NO_LINK, plainTrouble, remedyLabel, staying, type Failure } from './link';

const ACCOUNT: Account = {
  site: 'chess.com',
  username: 'example_player',
  name: 'Alex',
  title: null,
  url: 'https://www.chess.com/member/example_player',
  joined_at: '2021-03-01T10:00:00Z',
  last_online_at: null,
  ratings: { rapid: 1134, blitz: 980, bullet: null, daily: null },
  level: 'club',
  player_id: null,
};
const failure = (code: string, status: number | null = 404, message = 'The words of the server.'): Failure => ({ code, status, message });
const asking = { ...NO_LINK, username: 'example_player' };

describe('an account', () => {
  it('is shown by what everybody can see of it', () => {
    expect(factsOf(ACCOUNT)).toEqual(['Rapid 1134, blitz 980', 'On Chess.com since 2021']);
    expect(factsOf({ ...ACCOUNT, site: 'lichess', joined_at: null, ratings: { rapid: null, blitz: null, bullet: 1500, daily: 1710 } })).toEqual(['Bullet 1500, correspondence 1710', 'On Lichess']);
    expect(factsOf({ ...ACCOUNT, ratings: { rapid: null, blitz: null, bullet: null, daily: 1200 } })[0]).toBe('Daily 1200');
  });

  it('is asked about by the name it has there', () => {
    expect(found({ ...asking, username: '@Example_Player' }, ACCOUNT)).toMatchObject({ username: 'example_player', account: ACCOUNT, trouble: null });
    expect(hasPlayed(ACCOUNT)).toBe(true);
    expect(hasPlayed({ ...ACCOUNT, ratings: { rapid: null, blitz: null, bullet: null, daily: null } })).toBe(false);
  });

  it('that is here already can be opened, and is nobody new', () => {
    expect(found(asking, { ...ACCOUNT, player_id: 'main' })).toMatchObject({ account: null, trouble: { says: 'example_player is already here. Open their games?', remedies: ['open'], player: 'main' } });
  });

  it('is not an email address, but can be the address of a profile', () => {
    expect(nameTrouble({ ...asking, username: 'alex@example.com' })?.says).toBe('That is an email address. I need the name that others see on Chess.com.');
    for (const username of ['example_player', '@example_player', 'https://www.chess.com/member/example_player', 'https://lichess.org/@/example_player']) expect(nameTrouble({ ...asking, username })).toBeNull();
  });
});

describe('what can go wrong', () => {
  it('asks about the spelling and the other site when nobody has that name', () => {
    const { says, remedies } = linkTrouble(asking, failure('not_found'));
    expect(says).toBe('I cannot find example_player on Chess.com. Is it spelt like that, or is it on Lichess?');
    expect(remedies.map((one) => remedyLabel(one, 'chess.com'))).toEqual(['Look on Lichess']);
    expect(linkTrouble({ ...asking, site: 'lichess' }, failure('not_found')).says).toContain('on Lichess. Is it spelt like that, or is it on Chess.com?');
  });

  it('goes on without a site that does not answer, and without a turn that has not come', () => {
    expect(linkTrouble(asking, failure('unavailable', 503))).toMatchObject({ says: 'Chess.com is not answering. You can start without it, and I will look again later.', remedies: ['without', 'again'], waits: false, away: true });
    const now = Date.parse('2026-12-27T06:00:00Z');
    const full = linkTrouble(asking, { ...failure('too_many', 429, 'Too many people are waiting for their first game.'), retryAt: now + 3 * 86_400_000 }, now);
    expect(full.says).toMatch(/^Too many people are waiting for their first game\. You can try again on \d+ December\.$/);
    expect([full.remedies, full.away]).toEqual([['without', 'again'], undefined]);
  });

  it('tells a server that is away from a site that is, and waits for it', () => {
    for (const status of [null, 502, 504]) expect(linkTrouble(asking, failure('unavailable', status))).toMatchObject({ says: NOT_RUNNING, waits: true });
    // Nobody who reads the hosted copy can start it.
    expect(plainTrouble(failure('unavailable', null), Date.now(), true)).toMatchObject({ says: 'ChessBrain does not answer just now. This page tries again by itself.', waits: true });
  });

  it('otherwise says what the server says, and offers to try again unless that cannot help', () => {
    expect(plainTrouble(failure('internal', 500))).toMatchObject({ says: 'The words of the server.', remedies: ['again'] });
    expect(linkTrouble(asking, failure('bad_request', 400))).toMatchObject({ says: 'The words of the server.', remedies: [] });
  });

  it('offers nothing to start without to somebody who is here already', () => {
    expect(staying(linkTrouble(asking, failure('unavailable', 503)), 'chess.com')).toMatchObject({ says: 'Chess.com is not answering. Try again in a moment.', remedies: ['again'] });
    expect(staying(linkTrouble(asking, failure('too_many', 429)), 'chess.com')).toMatchObject({ says: 'The words of the server.', remedies: ['again'] });
    expect(staying(linkTrouble(asking, failure('unavailable', null)), 'chess.com', false)).toMatchObject({ says: 'I cannot reach ChessBrain. Start it on its computer, and try again.', remedies: ['again'], waits: false });
    expect(staying(linkTrouble(asking, failure('not_found')), 'chess.com').remedies).toEqual(['other_site']);
  });
});
