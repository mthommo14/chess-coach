// Why an answer did not come, in the coach's own voice, for the browser. The phone app has its own words.
import type { Server } from '@/api/server';
import { isHosted } from '@/api/site';
import type { TurnError } from '@/features/chat/chatReducer';

const OFFLINE = 'You are offline. The board and Stockfish still work.';
/** True on the computer that ChessBrain runs on, and on a phone that opens it from there. */
export const NOT_RUNNING = 'I cannot reach ChessBrain. Start it again on its computer, and this page carries on.';
/** The hosted copy, which nobody who reads this can start. */
const NOT_ANSWERING = 'ChessBrain does not answer just now. This page tries again by itself.';
export const awayText = (hosted: boolean): string => (hosted ? NOT_ANSWERING : NOT_RUNNING);
const NOT_SIGNED_IN = 'The coach is not signed in. On the computer that ChessBrain runs on, open a terminal, run claude and sign in.';

/** What stands in the way of an answer before anything was asked, unless it was just said about the last question. */
export function serverText(
  { away, newer, coach }: Server,
  { hosted, online, said }: { readonly hosted: boolean; readonly online: boolean; readonly said: TurnError['kind'] | null },
): { readonly text: string; readonly reload: boolean } | null {
  const line = (text: string, reload = false) => ({ text, reload });
  if (away || !online) {
    if (said === 'unreachable') return null;
    if (!online) return line(OFFLINE);
    return line(awayText(hosted));
  }
  if (newer) return line('ChessBrain was updated.', true);
  if (coach !== 'unavailable' || said === 'signed_out') return null;
  return line(hosted ? 'The coach cannot answer just now. Everything else works.' : `${NOT_SIGNED_IN} Everything else works.`);
}

/** `away` is whether the server is still away: the question can stand there since long before. */
export function troubleText({ kind, message }: TurnError, away: boolean, hosted = isHosted(), online = navigator.onLine): string {
  switch (kind) {
    case 'signed_out':
      return hosted
        ? 'The coach is not signed in. Whoever runs this copy of ChessBrain has to sign it in to Claude.'
        : `${NOT_SIGNED_IN} Then try again.`;
    case 'unreachable':
      if (hosted && !online) return OFFLINE;
      if (!away) return 'Your question did not get through.';
      return hosted ? 'ChessBrain does not answer just now. Your question is still here.' : NOT_RUNNING;
    case 'conflict':
      return 'I am still answering your last question, perhaps in another window. Try again when that is done.';
    case 'dropped':
      return 'The connection broke before my answer was whole.';
    case 'failed':
      return message;
  }
}
