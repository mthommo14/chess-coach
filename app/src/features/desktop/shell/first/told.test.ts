import type { Job, ReviewMoment, ReviewMove } from '@/api/types';

import { AGAIN, doingWords, foundIn, isYours, laterWords, noGamesItem, noneItem, PLAY_FIRST, PUZZLES_MEANWHILE, READING, readingItem, readItem, saysMore, stoppedItem, suits, turningPoint, type Fetched } from './told';

/** A game of which only the player's chances after each move matter here. */
const move = (ply: number, win: number, from = 0) => ({ ply, win, stop: true, fen_before: `8/8/8/8/8/8/8/8 ${ply % 2 === 1 ? 'w' : 'b'} - - 0 ${from + Math.ceil(ply / 2)}` }) as unknown as ReviewMove;
const review = (wins: readonly number[], moments: readonly number[]) => ({ id: 'g1', opponent: 'example_friend', moments: moments.map((ply) => ({ ply }) as ReviewMoment), moves: wins.map((win, index) => move(index + 1, win)) });

const textOf = (item: ReturnType<typeof readItem>) => item.parts.map((part) => (part.kind === 'text' ? part.text : part.kind === 'tool' ? `[${part.label}]` : '')).join(' ');

const job = (now: Partial<Job>): Job => ({ step: null, done: 0, total: 0, ready: null, ahead: null, asleep: false, ...now }) as Job;
const fetched = (now: Partial<Fetched> = {}): Fetched => ({ since: '2026-09-27', games: 0, asleep: false, today: '2026-12-27', ...now });

describe('what suits somebody who knows the rules', () => {
  it('offers puzzles, something to learn and a game at every level', () => {
    for (const level of ['new', 'beginner', 'club', 'strong', 'master'] as const) {
      const { options } = suits(level);
      expect(options.map((option) => option.begins?.kind ?? 'lesson')).toEqual(['puzzles', 'lesson', 'play']);
      expect(options[1]!.start).not.toBeNull();
    }
  });

  it('shows who has only just learned the rules how a game is won, and the others an opening for their level', () => {
    expect(suits('new').options[1]!.label).toBe('Show me how a game is won');
    expect(suits('beginner').options[1]!.detail).toBe('The Italian Game, move by move');
    expect(suits('strong').options[1]!.detail).toBe('The Catalan Opening, move by move');
  });
});

describe('the reading of somebody’s games', () => {
  it('says how far it is in the words of the server', () => {
    expect(doingWords(null)).toBe('Fetching your games');
    expect(doingWords(job({ step: 'Fetching your games from Chess.com' }))).toBe('Fetching your games from Chess.com');
    expect(doingWords(job({ step: 'Analysing your newest rapid games', done: 2, total: 4 }))).toBe('Analysing your newest rapid games, 2 of 4');
  });

  it('says who is waited for, whatever was done before', () => {
    expect(doingWords(job({ ahead: 1 }))).toBe('1 player is ahead of you');
    expect(doingWords(job({ ahead: 3, ready: 4 }))).toBe('3 players are ahead of you');
    expect(doingWords(job({ ahead: 3, asleep: true }))).toBe('Waiting for the computer');
    expect(doingWords(job({ ready: 1 }))).toBe('Your next games are in line');
  });

  it('says from which day on, how many there are, and that nobody has to wait here', () => {
    const says = (now: Partial<Fetched>) => textOf(readingItem(fetched(now), 'x', false)).replace(' [x]', '');
    expect(says({})).toBe('I am fetching your games since 27 September. The first ones are ready in a few minutes, and I carry on if you close the page.');
    expect(says({ games: 312 })).toBe('I have your games since 27 September, 312 in all, and look at the newest ones now. I carry on if you close the page.');
    expect(says({ since: null })).toMatch(/^I am fetching your games\. /);
    expect(says({ asleep: true })).toBe('The computer that reads the games is not on just now. Your place is kept, and I begin as soon as it is back.');
  });

  it('is one message that is put right where it stands', () => {
    const reading = readingItem(fetched(), 'Fetching your games', true);
    expect(reading).toMatchObject({ id: READING, status: 'streaming' });
    expect(textOf(reading)).toContain('Try this while you wait. [Fetching your games]');
    expect(textOf(readingItem(fetched(), 'Fetching your games', false))).not.toContain('Try this');
    expect(noneItem()).toMatchObject({ id: READING, status: 'done' });
    expect(textOf(noneItem())).toBe('I have looked for your games.');
    expect(textOf(stoppedItem('Chess.com did not answer.'))).toBe('I could not go on reading your games. Chess.com did not answer.');
    expect(textOf(stoppedItem('Chess.com stopped answering.', 140, true))).toBe('Chess.com stopped answering. The 140 games that came are here already, and I fetch the others later by myself.');
    expect(textOf(stoppedItem('Chess.com stopped answering.', 1))).toBe('Chess.com stopped answering. The one that came is here already.');
  });

  it('says what follows the first game, and how many there were once all are read', () => {
    const known = { games_asked: 20, analysed_of_kind: 1, games_of_kind: 30, time_class: 'rapid', since: null } as const;
    const first = readItem(known, false);
    expect(textOf(first)).toBe('I have read your last game, and go on with the others until your newest 20 are ready. You can close the page.');
    const end = (now: object) => textOf(readItem({ ...known, ...now }, true));
    expect(end({ analysed_of_kind: 20 })).toBe('I have read your newest 20 rapid games.');
    expect(end({ analysed_of_kind: 12, games_of_kind: 12, since: '2007-01-01' })).toBe('You asked for 20 rapid games, and there are only 12. I have read all of them.');
    expect(end({ analysed_of_kind: 1, games_of_kind: 1, since: '2007-01-01' })).toBe('You asked for 20 rapid games, and there is only 1. I have read it.');
    // It stopped half way, and there are more.
    expect(end({ analysed_of_kind: 4 })).toBe('I have read 4 of the 20 rapid games you asked for.');
    expect(end({ games_asked: null, analysed_of_kind: 40 })).toBe('I have read your newest 40 rapid games.');
    expect([saysMore(first), saysMore(readItem(known, true)), saysMore(undefined)]).toEqual([true, false, false]);
  });

  it('leaves nobody without something to do', () => {
    expect(AGAIN.options[0]!.begins).toEqual({ kind: 'reading' });
    expect(PUZZLES_MEANWHILE.options[0]!.begins?.kind).toBe('puzzles');
    expect(PLAY_FIRST.options[0]!.begins).toEqual({ kind: 'play', opponent: 1 });
    expect(textOf(noGamesItem())).toContain('I have found no games of standard chess there');
  });
});

describe('what the newest game turned on', () => {
  it('is the moment that changed the chances most', () => {
    expect(turningPoint(review([52, 50, 48, 20, 22, 60], [2, 4, 6]))?.ply).toBe(6);
    expect(turningPoint(review([52, 50, 48, 20, 22, 30], [2, 4, 6]))?.ply).toBe(4);
  });

  it('weighs a first move against even chances', () => {
    expect(turningPoint(review([10, 12], [1, 2]))?.ply).toBe(1);
  });

  it('leads to that move, by its number', () => {
    const { items: [item], choices } = foundIn(review([52, 50, 48, 20, 22, 60], [4, 6]), fetched({ games: 312 }));
    expect(textOf(item!)).toBe('I have looked at your last game, against example_friend. It turned on move 3. Shall we look?');
    expect(choices.options[0]!.begins).toEqual({ kind: 'game', id: 'g1', ply: 6 });
  });

  it('counts from where a game from a set-up position began', () => {
    const game = review([52, 10], [2]);
    expect(textOf(foundIn({ ...game, moves: [move(1, 52, 33), move(2, 10, 33)] }).items[0]!)).toContain('It turned on move 34.');
  });

  it('says so when nothing decided it', () => {
    const { items: [item], choices } = foundIn(review([50, 50], []));
    expect(textOf(item!)).toContain('No single move decided it.');
    expect(choices.options[0]!.begins).toEqual({ kind: 'game', id: 'g1', ply: 0 });
  });

  it('offers older games where there are too few, and only where that brings more', () => {
    const { items, choices } = foundIn(review([50, 50], []), fetched({ games: 6 }));
    expect(textOf(items[1]!)).toBe('There are only 6 games since 27 September. That is too few to see what you do often: about 20 are needed. Shall I bring in the last 12 months?');
    expect(choices.options.map(({ label, detail }) => [label, detail])).toEqual([['Show me that game', 'Against example_friend'], ['Bring in the last 12 months', 'From 27 December 2025']]);
    expect(choices.options[1]!.begins).toEqual({ kind: 'older', since: '2025-12-27' });
    for (const now of [{ games: 20 }, { games: 6, since: '2025-12-27' }, { games: 6, since: null }]) expect(foundIn(review([50, 50], []), fetched(now)).items).toHaveLength(1);
  });
});

describe('an account that could not be looked up', () => {
  const sought = { site: 'lichess', username: 'example_player', why: 'away' } as const;

  it('is looked for again, and becomes theirs only with a yes', () => {
    expect(laterWords(sought)).toBe('Lichess did not answer, so I will look for example_player again in a while. We can start without it.');
    const { words, choices } = isYours(sought, ['Rapid 1134', 'Here since 2021']);
    expect(words).toBe('Lichess answers again, and example_player is there. Rapid 1134. Here since 2021. Is that you?');
    expect(choices.options.map((option) => option.begins)).toEqual([{ kind: 'account', site: 'lichess', username: 'example_player' }, { kind: 'nothing' }]);
  });

  it('is looked for as well where it was not their turn', () => {
    const full = { ...sought, why: 'full' } as const;
    expect(laterWords(full)).toBe('It was too busy to link your account, so I will look for example_player again in a while. We can start without it.');
    expect(isYours(full, ['Rapid 1134']).words).toBe('I have found example_player on Lichess. Rapid 1134. Is that you?');
  });
});
