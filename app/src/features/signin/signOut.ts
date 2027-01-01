// Out of the hosted copy. What only this browser has goes to the server first, of every player who has used it, and then
// the browser forgets all of them.
import { api, ApiError } from '@/api/client';
import { chosenPlayer, playersWith } from '@/api/player';
import { allGoUp, onlyHere } from '@/features/desktop/drive/carry';
import { THREADS_KEYS } from '@/features/desktop/store/workspace';
import { showToast } from '@/features/desktop/toast';
import { choiceOf } from '@/features/players/usePlayers';
import { allAttemptsGoUp, ATTEMPTS_KEY, attemptsWaiting } from '@/features/puzzle/attemptQueue';

import { forgetEverybody, noteDeleted } from './forget';
import { leavingWords, type Left } from './signInText';

const NOTHING: Left = { threads: [], results: 0 };

/** Sends what the server does not have yet, each player's as theirs. Fails when something did not go for a reason that may pass. */
async function everythingGoesUp(): Promise<Left> {
  const { signed_in: signedIn, players } = await api.health();
  const chosen = chosenPlayer();
  // The page can still be used meanwhile, so whoever it is about comes last.
  const all = [...playersWith([...THREADS_KEYS, ATTEMPTS_KEY]).filter((player) => player !== chosen), chosen];
  let left = NOTHING;
  for (const player of all) {
    // Nothing goes up for a player who was removed. Without a session nobody is in the list, and the first request says so.
    const isThere = !signedIn || players.some(({ id }) => choiceOf(id) === player);
    const threads = isThere ? await allGoUp(player) : onlyHere(player);
    const results = await (isThere ? allAttemptsGoUp : attemptsWaiting)(player);
    left = { threads: [...left.threads, ...threads], results: left.results + results };
  }
  return left;
}

async function endSession(meant: boolean, everywhere: boolean): Promise<Left> {
  try {
    const left = await everythingGoesUp();
    if (left.threads.length + left.results > 0 && !meant) return left;
    await api.signOut(everywhere);
  } catch (error) {
    // It has ended already, and the sign-in is on the page. What has not gone up waits here until somebody is in again.
    if (error instanceof ApiError && error.code === 'unauthorized') return NOTHING;
    throw error;
  }
  forgetEverybody();
  window.location.replace('/');
  return NOTHING;
}

let ending: Promise<Left> | null = null;

/**
 * Ends the session and forgets what this browser kept of everybody (`forgetEverybody` says what stays). What the server
 * does not take is given back, and then nothing has ended, unless that is `meant`. Fails when something cannot go up now.
 * With `everywhere` every other browser of the account is signed out as well.
 */
export function signOut(meant = false, everywhere = false): Promise<Left> {
  // A second press waits for the first.
  ending ??= endSession(meant, everywhere).finally(() => {
    ending = null;
  });
  return ending;
}

/** What the button does: it asks before something is lost, and says so when nobody was signed out. */
export function leave(meant = false, everywhere = false) {
  signOut(meant, everywhere).then(
    (left) => {
      if (left !== NOTHING) showToast(leavingWords(left), { action: { label: 'Sign out anyway', run: () => leave(true, everywhere) } });
    },
    () => showToast('You are still signed in. Try again.', { tone: 'error' }),
  );
}

/** Deletes the account with everything in it, for good, and begins again at the door. Fails when the server did not do it. */
export async function deleteAccount() {
  await api.deleteAccount();
  forgetEverybody(true);
  noteDeleted();
  window.location.replace('/');
}
