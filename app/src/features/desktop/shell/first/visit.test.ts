import type { Account } from '@/api/types';

import { NOT_RUNNING } from '../../coach/trouble';
import { freeBoard, type Board } from '../../store/model';
import { engineMove, playFen, playMove, resign } from '../../store/play';
import { back, factsOf, found, LEVELS, named, NEW_VISIT, noteOf, questionOf, remedyLabel, startsFor, troubleOf, typedAnswer, wayOf, YOURS, type Failure } from './visit';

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
const fresh = freeBoard('b', { opponent: 1 });
const moved = playMove(fresh, 'e2e4', 0);
const answered = engineMove(moved, playFen(moved), 'g8f6', 1);

const failure = (code: string, status: number | null = 404, message = 'The words of the server.'): Failure => ({ code, status, message });
const asking = { ...wayOf(NEW_VISIT, 'account'), username: 'example_player' };

describe('an answer that is typed', () => {
  const labels = LEVELS.map(({ label }) => label);

  it('is known by its number and by its words', () => {
    expect(typedAnswer(labels, '3')).toBe(2);
    expect(typedAnswer(labels, ' a few GAMES. ')).toBe(1);
  });

  it('is none of them when it says something else', () => {
    expect(typedAnswer(labels, '5')).toBeNull();
    expect(typedAnswer(labels, 'How does a knight move?')).toBeNull();
    expect(typedAnswer(labels, '')).toBeNull();
  });
});

describe('the questions of a first visit', () => {
  it('begins with four answers, and with three once a piece was moved', () => {
    expect(startsFor(fresh).map(({ way }) => way)).toEqual(['learn', 'rules', 'account', 'play']);
    expect(questionOf(NEW_VISIT, fresh).lead).toBe('Hello. I am your chess coach.');
    expect(startsFor(moved).map(({ label }) => label)).toEqual(['Yes, play on', 'Teach me from the beginning', 'Look at my games']);
    expect(questionOf(NEW_VISIT, moved).lead).toBe('You have started. Shall we play on?');
  });

  it('asks who has never played for a name only, and who knows the rules how much they have played', () => {
    expect(wayOf(NEW_VISIT, 'learn').step).toBe('name');
    expect(named(wayOf(NEW_VISIT, 'learn'))).toBeNull();
    expect(named(wayOf(NEW_VISIT, 'rules'))?.step).toBe('level');
    expect(LEVELS.map(({ level }) => level)).toEqual(['new', 'beginner', 'club', 'strong']);
  });

  it('has a way back from every step, and keeps what was typed', () => {
    const rules = named({ ...wayOf(NEW_VISIT, 'rules'), name: 'Alex' })!;
    expect(back(rules)).toMatchObject({ step: 'name', name: 'Alex' });
    expect(back(back(rules)!)?.step).toBe('start');
    expect(back(NEW_VISIT)).toBeNull();
    const confirm = found(asking, ACCOUNT);
    expect(back(confirm)).toMatchObject({ step: 'account', username: 'example_player' });
    // Without the account the next question is how much they have played, and Back leads to the account.
    expect(back({ ...asking, step: 'level' })?.step).toBe('account');
  });
});

describe('an account', () => {
  it('is shown by what everybody can see of it', () => {
    expect(factsOf(ACCOUNT)).toEqual(['Rapid 1134, blitz 980', 'On Chess.com since 2021']);
    expect(factsOf({ ...ACCOUNT, site: 'lichess', joined_at: null, ratings: { rapid: null, blitz: null, bullet: 1500, daily: 1710 } })).toEqual(['Bullet 1500, correspondence 1710', 'On Lichess']);
    expect(factsOf({ ...ACCOUNT, ratings: { rapid: null, blitz: null, bullet: null, daily: 1200 } })[0]).toBe('Daily 1200');
  });

  it('that has never played is no trouble: the first game is played here', () => {
    const visit = found(asking, { ...ACCOUNT, ratings: { rapid: null, blitz: null, bullet: null, daily: null } });
    expect(visit).toMatchObject({ step: 'confirm', trouble: null });
    expect(questionOf(visit, fresh).about).toBe('There are no games there yet, so let us play the first one.');
    expect(questionOf(found(asking, ACCOUNT), fresh).about).toBeNull();
  });

  it('that is here already can be opened', () => {
    const visit = found(asking, { ...ACCOUNT, player_id: 'main' });
    expect(visit).toMatchObject({ step: 'account', trouble: { says: 'example_player is already here. Open their games?', remedies: ['open'], player: 'main' } });
  });
});

describe('what can go wrong', () => {
  it('asks about the spelling and the other site when nobody has that name', () => {
    const { says, remedies } = troubleOf(asking, failure('not_found'));
    expect(says).toBe('I cannot find example_player on Chess.com. Is it spelt like that, or is it on Lichess?');
    expect(remedies.map((one) => remedyLabel(one, 'chess.com'))).toEqual(['Look on Lichess']);
    expect(troubleOf({ ...asking, site: 'lichess' }, failure('not_found')).says).toContain('on Lichess. Is it spelt like that, or is it on Chess.com?');
  });

  it('goes on without a site that does not answer', () => {
    const { says, remedies, waits } = troubleOf(asking, failure('unavailable', 503));
    expect(says).toBe('Chess.com is not answering. You can start without it, and I will look again later.');
    expect([remedies, waits]).toEqual([['without', 'again'], false]);
  });

  it('tells a server that is away from a site that is, and waits for it', () => {
    for (const status of [null, 502, 504]) expect(troubleOf(asking, failure('unavailable', status))).toMatchObject({ says: NOT_RUNNING, waits: true });
    expect(troubleOf({ ...NEW_VISIT, step: 'name' }, failure('unavailable', null)).waits).toBe(true);
  });

  it('otherwise says what the server says, and offers to try again unless that cannot help', () => {
    expect(troubleOf(asking, failure('too_many', 429))).toMatchObject({ says: 'The words of the server.', remedies: ['again'] });
    expect(troubleOf(asking, failure('bad_request', 400)).remedies).toEqual([]);
  });
});

describe('the line under the board', () => {
  const checkmated = ['f2f3', 'e7e5', 'g2g4', 'd8h4'].reduce<Board>((board, uci, index) => (index % 2 === 0 ? playMove(board, uci, 0) : engineMove(board, playFen(board), uci, 1)), fresh);

  it('invites, says who thinks, and says the answer in words', () => {
    expect(noteOf(fresh)).toBe(YOURS);
    expect(noteOf(moved)).toBe('Black is thinking.');
    expect(noteOf(answered)).toBe('Black played knight f6. Your move.');
  });

  it('says how a game that is already over came out', () => {
    expect(noteOf(checkmated)).toBe('Checkmate. Black won.');
    expect(noteOf(resign(answered))).toBe('Black won.');
  });
});
