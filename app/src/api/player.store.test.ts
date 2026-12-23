/** The choice as a browser keeps it. The module reads it once, so each case loads it anew. */
import type * as PlayerModule from './player';

function open(kept: string | null, broken = false) {
  const store = new Map(kept === null ? [] : [['chess-coach.player.v1', kept]]);
  const fail = () => {
    throw new Error('no storage');
  };
  const localStorage = broken
    ? { getItem: fail, setItem: fail, removeItem: fail }
    : { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) };
  const replace = jest.fn();
  Object.assign(globalThis, { localStorage, window: { localStorage, location: { replace } } });
  let player!: typeof PlayerModule;
  jest.isolateModules(() => {
    player = jest.requireActual<typeof PlayerModule>('./player');
  });
  return { player, store, replace };
}

describe('the choice of player in a browser', () => {
  const before = { localStorage: globalThis.localStorage, window: globalThis.window };
  afterEach(() => Object.assign(globalThis, before));

  it('is kept, starts the app again, and holds until then', () => {
    const { player, store, replace } = open(null);
    player.choosePlayer('friend');
    expect([...store.values()]).toEqual(['friend']);
    expect(replace).toHaveBeenCalledWith('/');
    expect(player.playerHeaders()).toEqual({});
    expect(open('friend').player.playerHeaders()).toEqual({ 'X-Chess-Player': 'friend' });
  });

  it('is forgotten for the usual player', () => {
    const { player, store, replace } = open('friend');
    player.choosePlayer(null);
    expect(store.size).toBe(0);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('is the usual player, for good, in a browser that keeps nothing', () => {
    const { player, replace } = open('friend', true);
    expect(player.chosenPlayer()).toBeNull();
    player.choosePlayer('friend');
    expect(replace).not.toHaveBeenCalled();
  });
});
