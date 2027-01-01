// What this browser has kept goes when it is no longer of anybody who is here: after a sign-out, after an account was
// deleted, and when somebody else signs in than the last time.
import { KEY as PLAYER_KEY, NOBODY } from '@/api/player';
import { forgetAnswers } from '@/features/desktop/answers';
import { KEY as APPEARANCE_KEY } from '@/features/desktop/appearance';
import { KEY as STRICTER_KEY } from '@/features/desktop/library/progress/told';
import { KEY as TABLE_KEY } from '@/features/desktop/shell/table/kept';
import { workspace } from '@/features/desktop/store/workspace';

import { KEY as CODE_KEY } from './pending';
import { KEY as SESSION_KEY, WHO_KEY } from './session';

const OURS = 'chess-coach.';
/** How the app looks and lies, and who is here: of no player. */
const OF_THE_BROWSER: readonly string[] = [APPEARANCE_KEY, TABLE_KEY, PLAYER_KEY, SESSION_KEY, WHO_KEY, CODE_KEY, 'chess-coach.pieces.v1'];
/** It has no name of a player on it, and is of whoever used the browser last. */
const OF_THE_LAST: readonly string[] = ['chess-coach.next-game.v1'];

/** Whose something is by its name, as `keyFor` writes it. Null is the usual player, and undefined nobody in particular. */
export function ownerOf(name: string): string | null | undefined {
  if (!name.startsWith(OURS) || OF_THE_BROWSER.includes(name) || OF_THE_LAST.includes(name)) return undefined;
  return /^[^@]*@([^:]+)/.exec(name)?.[1] ?? null;
}

function drop(store: Storage, isGone: (name: string) => boolean) {
  for (const name of Object.keys(store)) if (isGone(name)) store.removeItem(name);
}

/**
 * Forgets everybody but these players. With `another` it is another account than before, and then what no player's name
 * stands on goes too: where they were in this window, and what they had begun before there was a player.
 */
export function forgetOthers(players: readonly (string | null)[], another: boolean) {
  // What waits to be written down is, so that it is not written after this.
  workspace.keepNow();
  try {
    const stays = new Set<string | null | undefined>([undefined, ...players, ...(another ? [] : [NOBODY])]);
    drop(window.localStorage, (name) => !stays.has(ownerOf(name)) || (another && OF_THE_LAST.includes(name)));
    if (another) drop(window.sessionStorage, (name) => name.startsWith(OURS));
  } catch {
    // No storage, so nothing was kept.
  }
}

const isStricter = (name: string): boolean => name === STRICTER_KEY || name.startsWith(`${STRICTER_KEY}@`);

/**
 * Forgets everybody, except how the app looks and who needs no telling that accuracy is counted more strictly. With
 * `deleted` the account is gone, and that goes too. The page is loaded again after this, and writes nothing more down.
 */
export function forgetEverybody(deleted = false) {
  // First of all, so that nothing that is still on its way is kept after this, or written down as the page goes.
  forgetAnswers();
  workspace.end();
  try {
    drop(window.localStorage, (name) => name !== APPEARANCE_KEY && (deleted || !isStricter(name)));
    // Where they were in this window, and what they looked for there.
    window.sessionStorage.clear();
  } catch {
    // No storage, so nothing was kept.
  }
}

// ---------- after an account was deleted ----------

const GONE_KEY = 'chess-coach.gone.v1';
/** This page is the one before it, and may come to the door itself in its last moment. */
let isLast = false;

/** For the page that opens after it. */
export function noteDeleted() {
  isLast = true;
  try {
    window.sessionStorage.setItem(GONE_KEY, 'yes');
  } catch {
    // Without storage the page that opens says nothing of it.
  }
}

/** Whether an account was deleted by the page before this one. It is said once. */
export function wasDeleted(): boolean {
  if (isLast) return false;
  try {
    const was = window.sessionStorage.getItem(GONE_KEY) !== null;
    window.sessionStorage.removeItem(GONE_KEY);
    return was;
  } catch {
    return false;
  }
}
