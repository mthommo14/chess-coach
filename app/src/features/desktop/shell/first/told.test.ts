import type { Job, ProgressMistake, ReviewMoment, ReviewMove } from '@/api/types';

import { AGAIN, COSTS, doingWords, FEW, foundIn, isYours, laterWords, lookingItem, noGamesItem, PLAY_FIRST, PUZZLES_MEANWHILE, READING, readingItem, readItem, stoppedItem, suits, turningPoint, whatCosts, type Fetched } from './told';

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
    expect(readItem()).toMatchObject({ id: READING, status: 'done' });
    // Where there were none, it does not claim to have read them.
    expect(readItem(true)).toMatchObject({ id: READING, status: 'done' });
    expect(textOf(readItem(true))).toBe('I have looked for your games.');
    expect(lookingItem({ analysed_games: 1, games_needed: 20 })).toMatchObject({ id: READING, status: 'done' });
    expect(textOf(lookingItem({ analysed_games: 14, games_needed: 20 }))).toBe('It takes about 20 games to see what you get wrong again and again. I have looked at 14 so far. I go on if you close the page, and tell you here what I find.');
    expect(textOf(stoppedItem('Chess.com did not answer.'))).toBe('I could not go on reading your games. Chess.com did not answer.');
    expect(textOf(stoppedItem('Chess.com stopped answering.', 140, true))).toBe('Chess.com stopped answering. The 140 games that came are here already, and I fetch the others later by myself.');
    expect(textOf(stoppedItem('Chess.com stopped answering.', 1))).toBe('Chess.com stopped answering. The one that came is here already.');
  });

  it('leaves nobody without something to do', () => {
    expect(AGAIN.options[0]!.begins).toEqual({ kind: 'reading' });
    expect(PUZZLES_MEANWHILE.options[0]!.begins?.kind).toBe('puzzles');
    expect(PLAY_FIRST.options[0]!.begins).toEqual({ kind: 'play', opponent: 1 });
    expect(textOf(noGamesItem())).toContain('There are no games there yet');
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

  it('leads to that move, by its number, and asks nothing that a later question would hide', () => {
    const { item, options } = foundIn(review([52, 50, 48, 20, 22, 60], [4, 6]));
    expect(textOf(item)).toBe('I have looked at your last game, against example_friend. It turned on move 3.');
    expect(options.map(({ label, detail, begins }) => [label, detail, begins])).toEqual([['Show me that game', 'Against example_friend', { kind: 'game', id: 'g1', ply: 6 }]]);
  });

  it('counts from where a game from a set-up position began', () => {
    const game = review([52, 10], [2]);
    expect(textOf(foundIn({ ...game, moves: [move(1, 52, 33), move(2, 10, 33)] }).item)).toContain('It turned on move 34.');
  });

  it('says so when nothing decided it', () => {
    const { item, options } = foundIn(review([50, 50], []));
    expect(textOf(item)).toContain('No single move decided it.');
    expect(options[0]!.begins).toEqual({ kind: 'game', id: 'g1', ply: 0 });
  });
});

describe('what costs somebody most', () => {
  const mistake = (now: Partial<ProgressMistake> = {}) => ({ pattern: 'left_piece_hanging', plain: 'leaving a piece where they can win it', count: 14, games: 9, ...now }) as ProgressMistake;
  const report = (seen: number, mistakes: readonly ProgressMistake[] = [mistake(), mistake({ pattern: 'missed_mate' })]) => ({ analysed_games: seen, games_needed: 20, mistakes, time_class: 'rapid' }) as const;
  const many = fetched({ games: 312 });
  const pressed = (news: ReturnType<typeof whatCosts>) => news!.options.map(({ label, begins }) => [label, begins]);

  it('is the first mistake of the page of progress, with how often it was, puzzles on it and the whole page', () => {
    const news = whatCosts(report(24), many, 'chess.com', false)!;
    expect(news.item).toMatchObject({ id: COSTS, status: 'done' });
    expect(textOf(news.item)).toBe('What costs you most is leaving a piece where they can win it: 14 times, in 9 of the 24 rapid games I have looked at. Shall we work on it?');
    expect(pressed(news)).toEqual([
      ['Give me puzzles on it', { kind: 'practise', request: { count: 10, pattern: 'left_piece_hanging', source: 'mix' } }],
      ['Show me the analysis', { kind: 'analysis' }],
    ]);
  });

  it('counts in words that are right for one of them, and for all of them', () => {
    const says = (now: Partial<ProgressMistake>) => textOf(whatCosts(report(20, [mistake(now)]), many, null, true)!.item);
    expect(says({ count: 1, games: 1 })).toContain('can win it: once in the 20 rapid games I have looked at.');
    expect(says({ count: 31, games: 20 })).toContain('can win it: 31 times, in all 20 rapid games I have looked at.');
  });

  it('is not made up where no mistake was costly', () => {
    const news = whatCosts(report(20, []), many, null, true)!;
    expect(textOf(news.item)).toBe('I have looked at 20 of your rapid games and found no costly mistake in them. Shall we solve a few puzzles?');
    expect(pressed(news)).toEqual([
      ['Give me puzzles', { kind: 'practise', request: { count: 5, source: 'library' } }],
      ['Show me the analysis', { kind: 'analysis' }],
    ]);
  });

  it('has no second line on its two buttons, so that both are whole on a phone', () => {
    for (const mistakes of [undefined, []]) {
      expect(whatCosts(report(20, mistakes), many, null, true)!.options.map(({ detail }) => detail)).toEqual([null, null]);
    }
  });

  it('waits for the twentieth game while more are on their way', () => {
    expect(whatCosts(report(19), many, null, false)).toBeNull();
    expect(whatCosts(report(0), many, null, true)).toBeNull();
  });

  it('says that there are too few games as soon as that is known, and offers puzzles all the same', () => {
    const news = whatCosts(report(1), fetched({ games: 6 }), null, false)!;
    expect(news.item.id).toBe(FEW);
    expect(textOf(news.item)).toBe('There are only 6 games since 27 September. That is too few to see what you get wrong again and again: about 20 are needed. Puzzles help all the same. I can also bring in the last 12 months.');
    expect(pressed(news)).toEqual([
      ['Give me a few puzzles', { kind: 'practise', request: { count: 5, source: 'library' } }],
      ['Bring in the last 12 months', { kind: 'older', since: '2025-12-27' }],
    ]);
    expect(textOf(whatCosts(report(1), fetched({ games: 1 }), null, false)!.item)).toMatch(/^There is only 1 game since 27 September\./);
  });

  it('says so too where there are many games, and few of the kind that counts', () => {
    expect(textOf(whatCosts(report(12), many, null, true)!.item)).toMatch(/^I have looked at 12 of your rapid games\. That is too few/);
  });

  it('offers older games only where that brings more', () => {
    for (const since of ['2025-12-27', null]) {
      const news = whatCosts(report(6), fetched({ games: 6, since }), null, true)!;
      expect(news.options.map(({ label }) => label)).toEqual(['Give me a few puzzles']);
      expect(textOf(news.item)).toMatch(/Puzzles help all the same\. I tell you here what I find once there are more\.$/);
    }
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
