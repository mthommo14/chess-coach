// Whose games the app is about, when the server has more than one player. It is read once and holds for as long as the
// page is open, so that a switch in another tab cannot mix two players on one screen. Only a first visit changes it in
// an open page, from nobody to the player it has just added.
export const KEY = 'chess-coach.player.v1';

/** Nobody yet: a first visit. No player on the server has this id, so what is asked or kept meanwhile is nobody else's. */
export const NOBODY = 'new';
/** The first visit of one more player on this computer. */
export const NEWCOMER_URL = `/?player=${NOBODY}`;

function kept(): string | null {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    return null; // no storage: the usual player
  }
}

function keep(id: string | null) {
  if (id) window.localStorage.setItem(KEY, id);
  else window.localStorage.removeItem(KEY);
}

/** The page was opened for somebody new. */
export const isNewcomer = () => /[?&]player=new(&|$)/.test(globalThis.location?.search ?? '');

/** Null is the usual player, whom the app and the server mean when nobody is named. */
let chosen = isNewcomer() ? NOBODY : kept();

export const chosenPlayer = (): string | null => chosen;

/** What every request carries, so the server knows whose data is asked for. */
export const playerHeaders = (id: string | null = chosen): Record<string, string> => (id ? { 'X-Chess-Player': id } : {});

/** Each player has their own chat, board and waiting results in this browser. The usual one's names stay as they were. */
export const keyFor = (key: string, id: string | null = chosen): string => (id ? `${key}@${id}` : key);

/** Everybody of whom this browser has something under one of these names. Null is the usual player. */
export function playersWith(names: readonly string[]): readonly (string | null)[] {
  try {
    const { localStorage } = window;
    const all = Array.from({ length: localStorage.length }, (_, at) => localStorage.key(at) ?? '');
    return [...new Set(all.flatMap((key) => names.flatMap((name) => (key === name ? [null] : key.startsWith(`${name}@`) ? [key.slice(name.length + 1)] : []))))];
  } catch {
    return []; // no storage, so nothing was kept
  }
}

/** Starts the app again as another player's, which clears everything on the screen and in memory. Whether it does. */
export function choosePlayer(id: string | null): boolean {
  try {
    keep(id);
  } catch {
    return false; // without storage the choice could not outlive the page it needs
  }
  window.location.replace('/');
  return true;
}

/** From here on the open page is about somebody else. Clearing what it knows of the one before is up to the caller. */
export function becomePlayer(id: string | null) {
  chosen = id;
  if (id === NOBODY) return;
  try {
    keep(id);
  } catch {
    // It holds for as long as the page is open.
  }
}
