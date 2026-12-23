// Why an answer did not come, in the coach's own voice, for the browser. The phone app has its own words.
import { isHosted } from '@/api/site';
import type { TurnError } from '@/features/chat/chatReducer';

export function troubleText({ kind, message }: TurnError, hosted = isHosted(), online = navigator.onLine): string {
  switch (kind) {
    case 'signed_out':
      return hosted
        ? 'The coach is not signed in. Whoever runs this copy of ChessBrain has to sign it in to Claude.'
        : 'The coach is not signed in on this computer. Open a terminal, run claude and sign in, and then try again.';
    case 'unreachable':
      if (!hosted) return 'ChessBrain is not running. Start it again and this page carries on.';
      return online ? 'ChessBrain does not answer just now. Your question is still here.' : 'You are offline. The board and Stockfish still work.';
    case 'conflict':
      return 'I am still answering your last question, perhaps in another window. Try again when that is done.';
    case 'dropped':
      return 'The connection broke before my answer was whole.';
    case 'failed':
      return message;
  }
}
