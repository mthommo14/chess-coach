import { choosePlayer } from '@/api/player';
import type { Player } from '@/api/types';

import { calledOf, playersOf, rightChoice } from './usePlayers';

jest.mock('@/api/player', () => ({ choosePlayer: jest.fn(), chosenPlayer: () => null }));

const ALEX: Player = { id: 'main', site: 'chess.com', username: 'example_player', name: 'Alex', time_zone: 'Australia/Perth', time_class: 'rapid', since: null, games_asked: null, added_here: false };
const FRIEND: Player = { id: 'friend', site: 'lichess', username: 'example_friend', name: null, time_zone: 'Europe/London', time_class: 'blitz', since: '2026-09-27', games_asked: null, added_here: true };
const BOTH = [ALEX, FRIEND];

describe('usePlayers', () => {
  beforeEach(() => jest.mocked(choosePlayer).mockClear());

  it('has the usual player loaded until another one is chosen', () => {
    expect(playersOf(BOTH, null).loaded).toBe(ALEX);
    expect(playersOf(BOTH, 'friend').loaded).toBe(FRIEND);
    expect(playersOf([], 'friend')).toMatchObject({ players: [], loaded: null });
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

  it('keeps the first player by their id when the usual one is not here', () => {
    expect(playersOf([FRIEND], null).loaded).toBeNull();
    expect(rightChoice([FRIEND], null)).toBe('friend');
    playersOf([{ ...FRIEND, id: 'another' }, FRIEND], 'friend').choose('another');
    expect(choosePlayer).toHaveBeenCalledWith('another');
  });
});

describe('whose page it is', () => {
  it('stays with the choice while that player is here', () => {
    expect(rightChoice(BOTH, 'friend')).toBe('friend');
    expect(rightChoice(BOTH, null)).toBeNull();
  });

  it('goes to the first player when the one before is gone, and to nobody when nobody is here', () => {
    expect(rightChoice(BOTH, 'gone')).toBeNull();
    expect(rightChoice([], 'gone')).toBeUndefined();
  });

  it('calls somebody by their name, then by their account, then you', () => {
    expect([ALEX, FRIEND, { name: null, username: '' }].map(calledOf)).toEqual(['Alex', 'example_friend', 'You']);
  });
});
