import type { ReviewMoment, ReviewMove } from '@/api/types';

import { AGAIN, doingWords, foundIn, isYours, laterWords, noGamesItem, PLAY_FIRST, PUZZLES_MEANWHILE, READING, readingItem, readItem, stoppedItem, suits, turningPoint } from './told';

/** A game of which only the player's chances after each move matter here. */
const move = (ply: number, win: number, from = 0) => ({ ply, win, stop: true, fen_before: `8/8/8/8/8/8/8/8 ${ply % 2 === 1 ? 'w' : 'b'} - - 0 ${from + Math.ceil(ply / 2)}` }) as unknown as ReviewMove;
const review = (wins: readonly number[], moments: readonly number[]) => ({ id: 'g1', opponent: 'example_friend', moments: moments.map((ply) => ({ ply }) as ReviewMoment), moves: wins.map((win, index) => move(index + 1, win)) });

const textOf = (item: ReturnType<typeof readItem>) => item.parts.map((part) => (part.kind === 'text' ? part.text : part.kind === 'tool' ? `[${part.label}]` : '')).join(' ');

describe('what suits somebody who knows the rules', () => {
  it('offers puzzles, something to learn and a game at every level', () => {
    for (const level of ['new', 'beginner', 'club', 'strong'] as const) {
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
    expect(doingWords({ step: 'Fetching your games from Chess.com', done: 0, total: 0 })).toBe('Fetching your games from Chess.com');
    expect(doingWords({ step: 'Analysing your newest rapid games', done: 2, total: 4 })).toBe('Analysing your newest rapid games, 2 of 4');
  });

  it('is one message that is put right where it stands', () => {
    const reading = readingItem('Fetching your games', true);
    expect(reading).toMatchObject({ id: READING, status: 'streaming' });
    expect(textOf(reading)).toContain('Try this while you wait. [Fetching your games]');
    expect(textOf(readingItem('Fetching your games', false))).not.toContain('Try this');
    expect(readItem()).toMatchObject({ id: READING, status: 'done' });
    // Where there were none, it does not claim to have read them.
    expect(readItem(true)).toMatchObject({ id: READING, status: 'done' });
    expect(textOf(readItem(true))).toBe('I have looked for your games.');
    expect(textOf(stoppedItem('Chess.com did not answer.'))).toBe('I could not go on reading your games. Chess.com did not answer.');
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

  it('leads to that move, by its number', () => {
    const { item, choices } = foundIn(review([52, 50, 48, 20, 22, 60], [4, 6]));
    expect(textOf(item)).toBe('I have looked at your last game, against example_friend. It turned on move 3. Shall we look?');
    expect(choices.options[0]!.begins).toEqual({ kind: 'game', id: 'g1', ply: 6 });
  });

  it('counts from where a game from a set-up position began', () => {
    const game = review([52, 10], [2]);
    expect(textOf(foundIn({ ...game, moves: [move(1, 52, 33), move(2, 10, 33)] }).item)).toContain('It turned on move 34.');
  });

  it('says so when nothing decided it', () => {
    const { item, choices } = foundIn(review([50, 50], []));
    expect(textOf(item)).toContain('No single move decided it.');
    expect(choices.options[0]!.begins).toEqual({ kind: 'game', id: 'g1', ply: 0 });
  });
});

describe('an account that could not be looked up', () => {
  const sought = { site: 'lichess', username: 'example_player' } as const;

  it('is looked for again, and becomes theirs only with a yes', () => {
    expect(laterWords(sought)).toBe('Lichess did not answer, so I look for example_player again in a while. We can start without it.');
    const { words, choices } = isYours(sought, ['Rapid 1134', 'Here since 2021']);
    expect(words).toBe('Lichess answers again, and example_player is there. Rapid 1134. Here since 2021. Is that you?');
    expect(choices.options.map((option) => option.begins)).toEqual([{ kind: 'account', ...sought }, { kind: 'nothing' }]);
  });
});
