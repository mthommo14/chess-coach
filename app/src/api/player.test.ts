import { becomePlayer, chosenPlayer, keyFor, NOBODY, playerHeaders } from './player';

describe('the chosen player', () => {
  it('is nobody in particular at first, and then nothing changes', () => {
    expect(chosenPlayer()).toBeNull();
    expect(playerHeaders()).toEqual({});
    expect(keyFor('chess-coach.chat.v1')).toBe('chess-coach.chat.v1');
  });

  it('has requests and saved work of their own', () => {
    expect(playerHeaders('friend')).toEqual({ 'X-Chess-Player': 'friend' });
    expect(keyFor('chess-coach.chat.v1', 'friend')).toBe('chess-coach.chat.v1@friend');
  });

  it('is nobody during a first visit, and the new player from its end on', () => {
    becomePlayer(NOBODY);
    expect([playerHeaders(), keyFor('threads')]).toEqual([{ 'X-Chess-Player': 'new' }, 'threads@new']);
    becomePlayer('friend');
    expect([playerHeaders(), keyFor('threads')]).toEqual([{ 'X-Chess-Player': 'friend' }, 'threads@friend']);
    becomePlayer(null);
  });
});
