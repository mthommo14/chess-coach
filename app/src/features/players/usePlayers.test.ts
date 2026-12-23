import { choosePlayer } from '@/api/player';

import { playerName, playersOf } from './usePlayers';

jest.mock('@/api/player', () => ({ choosePlayer: jest.fn(), chosenPlayer: () => null }));

const ALEX = { id: 'main', username: 'example_player', name: 'Alex', time_zone: 'Australia/Perth' };
const FRIEND = { id: 'friend', username: 'example_friend', name: null, time_zone: 'Europe/London' };
const BOTH = [ALEX, FRIEND];

describe('usePlayers', () => {
  beforeEach(() => jest.mocked(choosePlayer).mockClear());

  it('has the usual player loaded until another one is chosen', () => {
    expect(playersOf(BOTH, null).loaded).toBe(ALEX);
    expect(playersOf(BOTH, 'friend').loaded).toBe(FRIEND);
    expect(playersOf(BOTH, 'gone').loaded).toBe(ALEX);
    expect(playersOf([], 'friend')).toMatchObject({ players: [], loaded: null });
    expect(BOTH.map(playerName)).toEqual(['Alex', 'example_friend']);
  });

  it('switches to another player, and the usual one is kept as no choice at all', () => {
    playersOf(BOTH, null).choose('friend');
    playersOf(BOTH, 'friend').choose('main');
    expect(jest.mocked(choosePlayer).mock.calls).toEqual([['friend'], [null]]);
  });

  it('does nothing for the player already loaded or for one who is not here', () => {
    playersOf(BOTH, 'friend').choose('friend');
    playersOf(BOTH, null).choose('main');
    playersOf(BOTH, null).choose('nobody');
    playersOf([], null).choose('main');
    expect(choosePlayer).not.toHaveBeenCalled();
  });
});
