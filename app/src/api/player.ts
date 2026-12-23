// Whose games the app is about, when the server has more than one player. It is read once and holds for as long as the
// page is open, so that a switch in another tab cannot mix two players on one screen.
const KEY = 'chess-coach.player.v1';

function kept(): string | null {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    return null; // no storage: the first player
  }
}

/** Null is the first player, whom the app and the server mean when nobody is named. */
const chosen = kept();

export const chosenPlayer = (): string | null => chosen;

/** What every request carries, so the server knows whose data is asked for. */
export const playerHeaders = (id: string | null = chosen): Record<string, string> => (id ? { 'X-Chess-Player': id } : {});

/** Each player has their own chat, board and waiting results in this browser. The first one's names stay as they were. */
export const keyFor = (key: string, id: string | null = chosen): string => (id ? `${key}@${id}` : key);

/** Starts the app again as another player's, which clears everything on the screen and in memory. */
export function choosePlayer(id: string | null) {
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    return; // without storage the choice could not outlive the page it needs
  }
  window.location.replace('/');
}
