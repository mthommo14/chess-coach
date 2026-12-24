// What the coach put on the board, in a few words. Pure.
import type { BoardEvent } from '@/api/types';

/**
 * How long a line is, in full moves: "6 moves". When its caption is about its own first move, that
 * move is the subject and the rest is what comes after it: "5 moves ahead".
 */
function lineLabel({ moves, caption }: BoardEvent): string {
  const about = caption.replace(/^\d+\.+\s*/, '').startsWith(`${moves[0]?.san} is `);
  const count = Math.ceil((about ? moves.length - 1 : moves.length) / 2);
  if (count === 0) return 'One move';
  return `${count} ${count === 1 ? 'move' : 'moves'}${about ? ' ahead' : ''}`;
}

/** What kind of thing the coach put on the board, in a few words. */
export function eventLabel(event: BoardEvent): string {
  if (event.kind === 'find_move') return 'Find the move';
  if (event.kind === 'line') return lineLabel(event);
  return 'A position';
}
