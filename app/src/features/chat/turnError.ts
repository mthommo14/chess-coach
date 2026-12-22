// Why a turn failed and what to do about it, in words. Pure.
import type { ErrorCode } from '@/api/types';

import type { TurnError, TurnErrorKind } from './chatReducer';

/** How to start ChessBrain again, on the computer it runs on. */
export const START_AGAIN = 'Start it again on your computer with scripts/start.sh, or scripts\\start.ps1 on Windows';

/** A turn that began and then failed. Not being signed in to Claude has its own way out, so it is told apart. */
export function failureKind(code: ErrorCode, message: string): TurnErrorKind {
  return code === 'signed_out' || /sign in to Claude/i.test(message) ? 'signed_out' : 'failed';
}

const WHAT_TO_DO: Partial<Record<TurnErrorKind, string>> = {
  signed_out: 'The coach is not signed in to Claude. On the computer that runs ChessBrain, open a terminal, run claude and sign in. Then press Retry.',
  unreachable: `ChessBrain is not answering, so your message was not sent. ${START_AGAIN}. Then press Retry.`,
  conflict: 'The coach is still answering your last message, perhaps in another tab or on your phone. Wait for that answer to finish, then press Retry.',
};

/** What happened and what to do. For anything else the server's own sentence says it best. */
export const errorText = (error: TurnError): string => WHAT_TO_DO[error.kind] ?? error.message;
