// The open boards as they are kept in the browser, so a reload carries on where the player was. Pure.
// Everything read back is checked and rebuilt from its moves: a board that cannot be read is left out, and with none
// left the workspace starts fresh.
import { Chess } from 'chess.js';

import type { BoardEvent, Color, GameOutcome, MoveBy, PuzzleSet, TimeClass, TriedMove } from '@/api/types';
import { INITIAL_CHAT_STATE, chatReducer, type ChatState, type TranscriptItem, type TurnError } from '@/features/chat/chatReducer';
import { isFinished } from '@/features/puzzle/puzzleMachine';
import { sessionAt, type PuzzleSession } from '@/features/puzzle/session';
import type { SetProgress } from '@/features/puzzle/setProgress';

import type { Drill } from '../drill';
import { count, fields, flag, known, list, oneOf, text } from './check';
import { makeShow } from './layers';
import { lineFrom } from './line';
import { newTab, newWorkspace, type LibraryView, type Line, type Show, type Subject, type Tab, type Trial, type Workspace } from './model';

const VERSION = 1;
/** What is kept of a conversation here; the server has all of it. */
const MOST_MESSAGES = 60;
const MOST_CHATS = 10;

export interface Index {
  readonly version: number;
  readonly order: readonly string[];
  readonly closed: readonly { readonly id: string; readonly at: number }[];
  readonly active: string;
  readonly library: LibraryView | null;
  readonly visits: number;
}

export const indexOf = (space: Workspace): Index => ({
  version: VERSION,
  order: space.tabs.map((tab) => tab.id),
  closed: space.closed.map(({ tab, at }) => ({ id: tab.id, at })),
  active: space.active,
  library: space.library,
  visits: space.visits,
});

const trim = (chat: ChatState): ChatState => ({ ...chat, items: chat.items.slice(-MOST_MESSAGES) });
export const keptTab = (tab: Tab): Tab => ({ ...tab, chat: trim(tab.chat), past: tab.past.slice(0, MOST_CHATS).map(trim) });

// ---------- reading it back ----------

const COLORS: readonly Color[] = ['white', 'black'];
const PLAYERS: readonly MoveBy[] = ['me', 'coach', 'puzzle', 'engine', 'lesson'];
const SPEEDS: readonly TimeClass[] = ['rapid', 'blitz', 'bullet', 'daily'];
const OUTCOMES: readonly GameOutcome[] = ['won', 'lost', 'drew'];
const LIBRARIES: readonly LibraryView[] = ['games', 'puzzles', 'openings', 'progress', 'appearance'];
const SHOWS: readonly Show['kind'][] = ['why', 'best', 'line', 'lesson'];

function legalFen(value: unknown): string | null {
  const fen = text(value);
  if (fen === null) return null;
  try {
    return new Chess(fen) && fen;
  } catch {
    return null;
  }
}

function readLine(value: unknown): Line | null {
  const stored = fields(value);
  const start = legalFen(stored.start);
  if (start === null) return null;
  const moves = list(stored.moves).map(fields);
  const line = lineFrom(start, moves.map((move) => ({ uci: text(move.uci) ?? '' })), (index) => oneOf(moves[index]!.by, PLAYERS, 'me'));
  return { ...line, cursor: Math.max(0, Math.min(line.moves.length, count(stored.cursor, line.moves.length))) };
}

function readTrial(value: unknown): Trial | null {
  const stored = fields(value);
  const line = readLine(stored.line);
  if (!line) return null;
  const before = fields(stored.before);
  const find = fields(stored.find);
  const judged = fields(stored.judged);
  return {
    line,
    before: text(before.uci) && text(before.fen) && text(before.san) ? (stored.before as Trial['before']) : null,
    retryOf: typeof stored.retryOf === 'number' ? stored.retryOf : null,
    judged: text(judged.uci) && text(judged.comment) && Array.isArray(judged.reply_line) ? (stored.judged as TriedMove) : null,
    find: text(find.id) && legalFen(find.fen) && Array.isArray(find.answers) ? (stored.find as BoardEvent) : null,
  };
}

function readShow(value: unknown): Show | null {
  const stored = fields(value);
  const start = legalFen(stored.start);
  if (start === null) return null;
  const steps = list(stored.steps).map(fields).map((step) => ({
    uci: text(step.uci) ?? '',
    san: text(step.san) ?? '',
    says: text(step.says),
    attacks: known(list(step.attacks).map(text)),
    cp: typeof step.cp === 'number' ? step.cp : null,
  }));
  const show = makeShow(
    {
      kind: oneOf(stored.kind, SHOWS, 'line'),
      title: text(stored.title) ?? '',
      ask: text(stored.ask),
      start,
      startCp: typeof stored.startCp === 'number' ? stored.startCp : null,
      opening: text(stored.opening),
      arrows: list(stored.arrows).filter((arrow) => text(fields(arrow).from) && text(fields(arrow).to)) as Show['arrows'],
      highlights: known(list(stored.highlights).map(text)),
      until: count(stored.until, steps.length),
      event: text(stored.event),
      steps,
    },
    false,
  );
  return { ...show, at: Math.max(0, Math.min(show.steps.length, count(stored.at))) };
}

/** A half-solved puzzle starts again, with what already counts against it. */
function readSession(value: unknown, set: string, now: number): PuzzleSession | null {
  const stored = fields(value);
  const found = fields(stored.set);
  const progress = fields(stored.progress);
  const puzzles = list(found.puzzles).map(fields);
  const whole = found.id === set && puzzles.length > 0 && puzzles.every((one) => text(one.id) && legalFen(one.fen) && Array.isArray(one.solution) && Array.isArray(one.acceptable));
  if (!whole || typeof progress.results !== 'object' || progress.results === null) return null;
  const base = { set: stored.set as PuzzleSet, progress: stored.progress as SetProgress, pendingAttempt: (stored.pendingAttempt as PuzzleSession['pendingAttempt']) ?? null };
  const kept = stored.puzzle as PuzzleSession['puzzle'];
  const again = sessionAt(base, Math.min(puzzles.length, count(stored.index)), now);
  // A finished one keeps the player's own moves and wrong tries.
  return again.puzzle && kept?.puzzle?.id === again.puzzle.puzzle.id && isFinished(kept) && isFinished(again.puzzle) ? { ...again, puzzle: kept } : again;
}

function readSubject(value: unknown, now: number): Subject | null {
  const stored = fields(value);
  const id = text(stored.id);
  if (stored.kind === 'play') return { kind: 'play', label: text(stored.label) };
  if (id === null) return null;
  switch (stored.kind) {
    case 'game':
      return { kind: 'game', id, speed: oneOf(stored.speed, SPEEDS, 'rapid'), outcome: oneOf(stored.outcome, OUTCOMES, 'drew'), ready: flag(stored.ready) };
    case 'puzzles':
      return { kind: 'puzzles', id, session: readSession(stored.session, id, now) };
    case 'lesson': {
      const drill = fields(stored.drill);
      const whole = Array.isArray(fields(drill.line).moves) && typeof drill.at === 'number' && typeof drill.slips === 'object';
      return { kind: 'lesson', id, name: text(stored.name), branch: text(stored.branch), drill: whole ? (stored.drill as Drill) : null };
    }
    default:
      return null;
  }
}

function readItem(value: unknown): TranscriptItem | null {
  const item = fields(value);
  if (!text(item.id) || !text(item.createdAt)) return null;
  if (item.kind === 'user' || item.kind === 'notice') return text(item.text) === null ? null : (value as TranscriptItem);
  const whole = item.kind === 'assistant' && Array.isArray(item.parts) && item.parts.every((part) => text(fields(part).id) && text(fields(part).kind));
  return whole ? (value as TranscriptItem) : null;
}

const FAILURES = ['failed', 'signed_out', 'conflict', 'unreachable', 'dropped'] as const;

/** Why the last message has no whole answer. The browser can end the stream before the page has gone, so this is kept. */
function readFailure(value: unknown, items: readonly TranscriptItem[]): TurnError | null {
  const error = fields(value);
  const message = text(error.message);
  const last = items.at(-1);
  if (!message || last?.kind !== 'assistant' || last.status !== 'failed' || !items.some((item) => item.kind === 'user' && item.id === error.retryOf)) return null;
  return { kind: oneOf(error.kind, FAILURES, 'failed'), message, retryOf: text(error.retryOf) };
}

/** A chat that was being answered when the page closed can be asked again. In another window it may still be going. */
function readChat(value: unknown, elsewhere: boolean): ChatState {
  const stored = fields(value);
  const chat = { sessionId: text(stored.sessionId), items: known(list(stored.items).map(readItem)) };
  const turn = fields(stored.turn);
  if (elsewhere && turn.status !== 'idle' && text(turn.assistantId)) return { ...INITIAL_CHAT_STATE, ...chat, turn: stored.turn as ChatState['turn'] };
  const settled = chatReducer(INITIAL_CHAT_STATE, { type: 'hydrate', ...chat });
  return settled.error ? settled : { ...settled, error: readFailure(stored.error, chat.items) };
}

/** A board as it was, or null when it cannot be read. `elsewhere` when another window of the browser has just saved it. */
export function readTab(value: unknown, now: number, elsewhere = false): Tab | null {
  const stored = fields(value);
  const id = text(stored.id);
  const subject = readSubject(stored.subject, now);
  const kept = readLine(stored.line);
  if (!id || !subject || !kept) return null;
  const puzzle = subject.kind === 'puzzles' ? subject.session?.puzzle : null;
  const line = puzzle ? { start: puzzle.startFen, moves: puzzle.played, cursor: isFinished(puzzle) ? Math.min(kept.cursor, puzzle.played.length) : puzzle.played.length } : kept;
  const side = oneOf(stored.side, COLORS, 'white');
  return newTab(id, subject, {
    name: text(stored.name),
    line,
    side,
    orientation: oneOf(stored.orientation, COLORS, side),
    shared: flag(stored.shared),
    trial: readTrial(stored.trial),
    show: readShow(stored.show),
    last: readShow(stored.last),
    retry: typeof stored.retry === 'number' ? stored.retry : null,
    note: text(fields(stored.note).title) || text(fields(stored.note).text) ? (stored.note as Tab['note']) : null,
    pane: oneOf(stored.pane, ['tool', 'moves', 'engine'] as const, 'tool'),
    coachUp: flag(stored.coachUp),
    opponent: oneOf(stored.opponent, ['near', 1, 3, 5, 8] as const, 'near'),
    lines: oneOf(stored.lines, [1, 2, 3] as const, 1),
    arrows: flag(stored.arrows),
    revealed: flag(stored.revealed),
    draft: text(stored.draft) ?? '',
    chat: readChat(stored.chat, elsewhere),
    past: list(stored.past).slice(0, MOST_CHATS).map((chat) => readChat(chat, false)),
    used: count(stored.used),
  });
}

export function readIndex(value: unknown): Index | null {
  const stored = fields(value);
  if (stored.version !== VERSION) return null;
  return {
    version: VERSION,
    order: known(list(stored.order).map(text)),
    closed: list(stored.closed).map(fields).flatMap((one) => (text(one.id) ? [{ id: text(one.id)!, at: count(one.at) }] : [])),
    active: text(stored.active) ?? '',
    library: stored.library === null ? null : oneOf<LibraryView | ''>(stored.library, LIBRARIES, '') || null,
    visits: count(stored.visits, 1),
  };
}

/** The workspace from its index and its boards. `active` is this window's own, when it had one. */
export function restore(index: Index | null, board: (id: string) => Tab | null, freshId: string, active: string | null = null): Workspace {
  const tabs = index ? known(index.order.map(board)) : [];
  if (!index || tabs.length === 0) return newWorkspace(freshId);
  const chosen = [active, index.active].find((id) => tabs.some((tab) => tab.id === id)) ?? tabs[0]!.id;
  const closed = index.closed.flatMap(({ id, at }) => {
    const tab = board(id);
    return tab ? [{ tab, at }] : [];
  });
  return { tabs, active: chosen, closed, library: index.library, visits: Math.max(index.visits, ...tabs.map((tab) => tab.used)) };
}

// ---------- more than one window ----------

/** What another window saved of a board that is open here too. An answer being read here is only complete here. */
export const adopt = (mine: Tab, saved: Tab): Tab => (mine.chat.turn.status === 'idle' ? saved : { ...saved, chat: mine.chat });

/** The order to save: this window's, with the boards others opened since it last looked. */
export function mergeOrder(mine: readonly string[], seen: readonly string[], stored: readonly string[]): readonly string[] {
  return [...mine, ...stored.filter((id) => !seen.includes(id) && !mine.includes(id))];
}

/** This window's boards after another has opened or closed some. The one on show here stays. */
export function follow(space: Workspace, seen: readonly string[], stored: readonly string[], board: (id: string) => Tab | null): Workspace {
  const gone = (id: string) => id !== space.active && seen.includes(id) && !stored.includes(id);
  const added = known(stored.filter((id) => !seen.includes(id) && !space.tabs.some((tab) => tab.id === id)).map(board));
  const tabs = [...space.tabs.filter((tab) => !gone(tab.id)), ...added];
  return tabs.length === space.tabs.length && added.length === 0 ? space : { ...space, tabs };
}
