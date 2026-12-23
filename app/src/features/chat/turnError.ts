// Why a turn failed and what to do about it, in words. 
import { isHosted } from '@/api/site';
import type { ErrorCode } from '@/api/types';

import type { TurnError, TurnErrorKind } from './chatReducer';

/** What to do when ChessBrain does not answer: start it again, where that is something the player can do. */
export const startAgain = () =>
  isHosted() ? 'Check your internet connection' : 'Start it again on your computer with scripts/start.sh, or scripts\\start.ps1 on Windows';

/** A turn that began and then failed. Not being signed in to Claude has its own way out, so it is told apart. */
export function failureKind(code: ErrorCode, message: string): TurnErrorKind {
  return code === 'signed_out' || /sign in to Claude/i.test(message) ? 'signed_out' : 'failed';
}

const WHAT_TO_DO: Partial<Record<TurnErrorKind, string>> = {
  signed_out: 'The coach is not signed in to Claude. On the computer that runs ChessBrain, open a terminal, run claude and sign in. Then press Retry.',
  conflict: 'The coach is still answering your last message, perhaps in another tab or on your phone. Wait for that answer to finish, then press Retry.',
};

/** What happened and what to do. For anything else the server's own sentence says it best. */
export const errorText = (error: TurnError): string =>
  error.kind === 'unreachable'
    ? `ChessBrain is not answering, so your message was not sent. ${startAgain()}. Then press Retry.`
    : (WHAT_TO_DO[error.kind] ?? error.message);
