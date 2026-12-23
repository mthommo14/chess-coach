import { chosenPlayer, keyFor, playerHeaders } from './player';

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
});
