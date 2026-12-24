// What version 1 kept, a row of boards with the conversations of each, read as threads. Pure. Each board becomes a
// thread with its newest conversation, and each earlier conversation a thread of its own.
import type { BoardState } from '@/api/types';
import { INITIAL_CHAT_STATE, type ChatState, type TranscriptItem, type UserItem } from '@/features/chat/chatReducer';
import { count, fields, flag, known, list, oneOf, text, type Fields } from '@/lib/check';

import { nextColor } from '../threads';
import { newBoard, PLAY, type Board, type LibraryView, type Opponent, type Subject, type Thread } from './model';
import { positionBoard } from './play';
import { COLORS, countsOf, OUTCOMES, readDrill, readItem, readLine, readMoves, readResume, readShow, readTrial, SPEEDS } from './stored';
import { isUntouched, makeThread } from './threads';
import { FROM_BEFORE } from './words';

export const INDEX_1 = 'chess-coach.boards.v1';
export const BOARD_1 = 'chess-coach.board.v1';

const VIEWS: Readonly<Record<string, LibraryView>> = { games: 'games', puzzles: 'puzzles', openings: 'lessons', progress: 'progress', appearance: 'you' };
/** The four strengths there were, as steps of the ten there are now. */
const STEPS: Readonly<Record<number, Opponent>> = { 1: 3, 3: 5, 5: 7, 8: 10 };
/** Boards only counted their visits, so the order is known and not the time. */
const APART_MS = 60_000;

interface Row {
  readonly order: readonly string[];
  readonly active: string | null;
  readonly library: LibraryView | null;
}

/** The row of boards, or null when version 1 was never here. */
export function readRow(value: unknown): Row | null {
  const stored = fields(value);
  if (stored.version !== 1) return null;
  return { order: known(list(stored.order).map(text)), active: text(stored.active), library: VIEWS[text(stored.library) ?? ''] ?? null };
}

function readSubject(value: unknown): Subject | null {
  const stored = fields(value);
  const id = text(stored.id);
  if (stored.kind === 'play') return { ...PLAY, label: text(stored.label) };
  if (id === null) return null;
  switch (stored.kind) {
    case 'game':
      return { kind: 'game', id, speed: oneOf(stored.speed, SPEEDS, 'rapid'), outcome: oneOf(stored.outcome, OUTCOMES, 'drew'), opponent: null, endedAt: null, players: null, ready: flag(stored.ready), moments: null, toSee: [] };
    case 'puzzles': {
      const session = fields(stored.session);
      const { puzzle: _, ...puzzle } = fields(session.puzzle);
      return { kind: 'puzzles', id, ...countsOf(session), session: null, resume: readResume({ index: session.index, puzzle, pending: session.pendingAttempt }), waits: null };
    }
    case 'lesson':
      return { kind: 'lesson', id, name: text(stored.name), count: 0, done: 0, branch: text(stored.branch), drill: readDrill(stored.drill) };
    default:
      return null;
  }
}

function readBoard(stored: Fields): Board | null {
  const id = text(stored.id);
  const subject = readSubject(stored.subject);
  const line = subject && readMoves(stored.line, subject);
  if (!id || !subject || !line) return null;
  const side = oneOf(stored.side, COLORS, 'white');
  return newBoard(id, subject, {
    line,
    side,
    orientation: oneOf(stored.orientation, COLORS, side),
    trial: readTrial(stored.trial),
    show: readShow(stored.show),
    last: readShow(stored.last),
    retry: typeof stored.retry === 'number' ? stored.retry : null,
    opponent: STEPS[count(stored.opponent)] ?? 'near',
    revealed: flag(stored.revealed),
  });
}

/**
 * A conversation, with the question that has no whole answer. Its words are kept until the server has been asked for
 * them: it can have forgotten an old one.
 */
function readChat(value: unknown): Pick<Thread, 'chat' | 'cut' | 'words' | 'asked'> {
  const stored = fields(value);
  const sessionId = text(stored.sessionId);
  const all = known(list(stored.items).map(readItem));
  const last = all.at(-1);
  const whole = last?.kind !== 'user' && !(last?.kind === 'assistant' && last.status === 'streaming') && text(fields(stored.error).retryOf) === null;
  const question = whole ? null : (all.findLast((item): item is UserItem => item.kind === 'user') ?? null);
  // What there was of the answer comes again with the whole of it.
  const items = (question ? all.slice(0, all.indexOf(question) + 1) : all).map((item): TranscriptItem => ({ ...item, local: FROM_BEFORE }));
  const chat: ChatState = { ...INITIAL_CHAT_STATE, sessionId, items };
  const asked = all.find((item): item is UserItem => item.kind === 'user' && item.text.trim() !== '');
  return { chat, cut: question?.id ?? null, words: 'kept', asked: asked?.text ?? null };
}

/** The board an earlier conversation was last about. */
function boardOfChat(id: string, { items }: ChatState): Board {
  const state = items.findLast((item): item is UserItem & { readonly board: BoardState } => item.kind === 'user' && Boolean(item.board))?.board;
  const line = state ? readLine({ start: state.start_fen, moves: state.moves }) : null;
  return line ? positionBoard(id, line.start, { line, side: state!.orientation, orientation: state!.orientation }) : positionBoard(id, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
}

/** Every thread that the row of version 1 makes. A board that cannot be read is left out. */
export function threadsFrom(row: Row, board: (id: string) => unknown, newId: () => string, now: number): readonly Thread[] {
  const tabs = row.order.flatMap((id) => {
    const stored = fields(board(id));
    const read = readBoard(stored);
    return read ? [{ stored, board: read, used: count(stored.used) }] : [];
  });
  const oldest = [...tabs].sort((a, b) => a.used - b.used);
  const found = oldest.flatMap(({ stored, board: read }) => [
    // The newest of the earlier ones came first.
    ...list(stored.past).toReversed().map((past): Partial<Thread> & { readonly board: Board } => {
      const chat = readChat(past);
      return { ...chat, board: boardOfChat(newId(), chat.chat) };
    }).filter(({ chat }) => chat!.items.length > 0),
    { ...readChat(stored.chat), board: read, id: read.id, name: text(stored.name), draft: text(stored.draft) ?? '' },
  ]);
  return found.reduce<readonly Thread[]>((threads, { board: read, id = newId(), ...set }, index) => {
    const thread = makeThread(id, nextColor(threads), [read], { ...set, used: now - (found.length - index) * APART_MS });
    // A board that was opened and never touched has nothing to bring over.
    return isUntouched(thread) ? threads : [...threads, thread];
  }, []);
}
