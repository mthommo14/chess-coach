// The threads as they are kept in the browser, so that a reload goes on where the player was. Pure. The words of a
// conversation are the server's; what is kept of it here is only what the server does not have. A puzzle set is fetched
// again too. A board that cannot be read is left out, a thread without any as well, and with none left the workspace
// starts fresh.
import type { Move, Walk } from '@/api/types';
import { INITIAL_CHAT_STATE, type TurnError } from '@/features/chat/chatReducer';
import type { SetProgress } from '@/features/puzzle/setProgress';
import { count, fields, flag, known, list, oneOf, text } from '@/lib/check';

import { isThreadColor, nextColor } from '../threads';
import { hold } from './line';
import { newBoard, PLAY, type Acted, type Board, type Carried, type Choice, type Choices, type Clock, type LibraryView, type Line, type Opponent, type Parts, type PuzzlesSubject, type Subject, type Thread, type Waiting, type Watch, type Workspace } from './model';
import { isLeft, joined, partsOf, whoseOf, type Thing } from './parts';
import { ownLine } from './soFar';
import { COLORS, OUTCOMES, readDrawn, readDrill, readEvent, readItem, readMarks, readMoves, readResume, readShow, readTrial } from './stored';
import { elsewhere, resumeOf } from './subjects';
import { makeThread, newWorkspace } from './threads';
import { untried } from './walk';
import { askedOf, keptItems, pendingOf, withItems } from './words';

const VERSION = 2;
/**
 * Raised with every new thing that a thread can hold. A page from before that can still be open on another device for
 * days: it leaves such a thread on the server as it is, instead of sending it again without what it does not know.
 */
export const FORMAT = 5;

/** What there is besides the threads. */
export interface Index {
  readonly version: number;
  readonly order: readonly string[];
  readonly active: string;
  readonly library: LibraryView | null;
  readonly at: string | null;
  readonly draft: string;
  readonly visits: number;
}

export const indexOf = ({ threads, active, library, at, draft, visits }: Workspace): Index => ({
  version: VERSION,
  order: threads.map((thread) => thread.id),
  active,
  library,
  at,
  draft,
  visits,
});

function keptSubject(subject: Subject): Subject {
  if (subject.kind === 'play' && subject.after) return { ...subject, after: keptSubject(subject.after) as PuzzlesSubject };
  return subject.kind === 'puzzles' ? { ...subject, session: null, resume: resumeOf(subject) } : subject;
}

/** A thread as it is written down. `turns` is how many questions the server has of it, as far as this window knows. */
export function keptThread(thread: Thread) {
  const { chat, words, boards, ...rest } = thread;
  const { error } = chat;
  return {
    ...rest,
    version: FORMAT,
    boards: boards.map((board) => ({ ...board, line: ownLine(board), subject: keptSubject(board.subject) })),
    session: chat.sessionId,
    turns: words === 'here' ? askedOf(chat) : null,
    items: keptItems(chat),
    cut: pendingOf(chat)?.id ?? (words === 'here' ? null : thread.cut),
    // An answer that was only cut off is looked for on the server.
    error: error?.retryOf && error.kind !== 'dropped' ? error : null,
  };
}

// ---------- reading it back ----------

export const LIBRARIES: readonly LibraryView[] = ['play', 'games', 'puzzles', 'lessons', 'ai', 'encyclopedia', 'progress', 'you'];
const AI_STATUS = ['playing', 'your_move', 'paused', 'reviewing', 'done'] as const;
const GOALS = ['win', 'draw', 'queen'] as const;
const FAILURES: readonly TurnError['kind'][] = ['failed', 'signed_out', 'conflict', 'unreachable', 'dropped'];
const LEVELS = 10;

const readMove = (value: unknown): Move | null => (text(fields(value).uci) && text(fields(value).san) ? (value as Move) : null);

/** A move that waited for its set is made again when the page is, and so is a set that could not be made. */
function readWaits(value: unknown): Waiting | null {
  const stored = fields(value);
  const puzzle = text(stored.puzzle);
  const last = fields(stored.last);
  const [from, to] = [text(last.from), text(last.to)];
  if (puzzle === null) return null;
  return { puzzle, last: from && to ? { from, to } : null, makes: stored.makes ? (stored.makes as Waiting['makes']) : null, tried: text(stored.tried), failed: false };
}

function readWalk(value: unknown, id: string): Walk | null {
  const walk = fields(value);
  return walk.id === id && readEvent(walk.board) && Array.isArray(walk.parts) && text(walk.status) && text(walk.how) ? (value as Walk) : null;
}

/** A clock comes back standing: nobody was at the board in between. */
function readClock(value: unknown): Clock | null {
  const { base, add, white, black } = fields(value);
  return count(base) > 0 ? { base: count(base), add: count(add), white: count(white), black: count(black), since: null } : null;
}

function readSubject(value: unknown): Subject | null {
  const stored = fields(value);
  const id = text(stored.id);
  const title = text(stored.title);
  if (stored.kind === 'play') {
    const after = readSubject(stored.after);
    return {
      ...PLAY,
      label: text(stored.label),
      goal: GOALS.find((goal) => goal === stored.goal) ?? null,
      resigned: flag(stored.resigned),
      game: text(stored.game),
      people: stored.people ? { turns: flag(fields(stored.people).turns) } : null,
      clock: readClock(stored.clock),
      pasted: text(stored.pasted),
      after: after?.kind === 'puzzles' ? after : null,
      looked: text(stored.looked),
      // A warning is worked out again.
    };
  }
  // A lesson that never began has none either.
  if (!id) return null;
  switch (stored.kind) {
    case 'game':
      return {
        kind: 'game',
        id,
        outcome: oneOf(stored.outcome, OUTCOMES, 'drew'),
        opponent: text(stored.opponent),
        endedAt: text(stored.endedAt),
        players: text(stored.players),
        ready: flag(stored.ready),
        moments: Array.isArray(stored.moments) ? stored.moments.filter((ply) => typeof ply === 'number') : null,
        toSee: stored.toSee === null ? null : list(stored.toSee).filter((ply) => typeof ply === 'number'),
        ...(Array.isArray(stored.told) ? { told: stored.told.filter((ply) => typeof ply === 'number') } : {}),
      };
    case 'puzzles':
      return { kind: 'puzzles', id, title, count: count(stored.count), done: count(stored.done), session: null, resume: readResume(stored.resume), waits: readWaits(stored.waits) };
    case 'lesson':
      return { kind: 'lesson', id, name: text(stored.name), count: count(stored.count), done: count(stored.done), branch: text(stored.branch), drill: readDrill(stored.drill) };
    case 'walk': {
      const reply = fields(stored.reply);
      return {
        kind: 'walk',
        id,
        title: title ?? 'Lesson',
        walk: readWalk(stored.walk, id),
        from: count(stored.from),
        going: flag(stored.going),
        trying: text(stored.trying),
        reply: text(reply.result) && Array.isArray(reply.line) ? (stored.reply as Extract<Subject, { kind: 'walk' }>['reply']) : null,
      };
    }
    case 'ai':
      return { kind: 'ai', id, title: title ?? 'AI game', status: AI_STATUS.find((status) => status === stored.status) ?? null, mine: COLORS.find((color) => color === stored.mine) ?? null };
    case 'note':
      return { kind: 'note', id, title: title ?? 'Note', at: count(stored.at), answer: readMove(stored.answer), question: text(stored.question), tries: count(stored.tries), verdict: text(stored.verdict), text: text(stored.text) ?? '', after: list(stored.after).flatMap((one) => readMove(one) ?? []) };
    default:
      return null;
  }
}

function readOpponent(value: unknown): Opponent | null {
  if (value === null) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= LEVELS ? value : 'near';
}

/** How many moves led to a game. Where that was not written down it follows from the puzzle that the game goes on from. */
function readLead(value: unknown, after: PuzzlesSubject | null, { start, moves }: Line): number {
  const puzzle = after?.resume?.puzzle;
  const lead = puzzle?.phase === 'good' && puzzle.other?.fen === start ? 1 : 0;
  return Math.max(0, Math.min(moves.length, count(value, lead)));
}

function readBoard(value: unknown): Board | null {
  const stored = fields(value);
  const id = text(stored.id);
  const about = readSubject(stored.subject);
  const line = about && readMoves(stored.line, about);
  if (!id || !about || !line) return null;
  const subject = about.kind === 'play' ? { ...about, lead: readLead(fields(stored.subject).lead, about.after, line) } : about;
  const side = oneOf(stored.side, COLORS, 'white');
  // A move that was being looked at is asked for again.
  return untried(
    newBoard(id, subject, {
      name: text(stored.name),
      line,
      side,
      orientation: oneOf(stored.orientation, COLORS, side),
      trial: readTrial(stored.trial),
      show: readShow(stored.show),
      retry: typeof stored.retry === 'number' ? stored.retry : null,
      clue: readMarks(stored.clue),
      drawn: readDrawn(stored.drawn),
      opponent: readOpponent(stored.opponent),
      revealed: flag(stored.revealed),
    }),
  );
}

/** Before a game knew its review (`looked`), that was the board right after it. */
const withReviews = (boards: readonly Board[]): readonly Board[] =>
  boards.map((board, index) => {
    const next = boards[index + 1]?.subject;
    return board.subject.kind === 'play' && next?.kind === 'game' ? { ...board, subject: { ...board.subject, looked: next.id } } : board;
  });
const BEFORE_LOOKED = 4;

function readChoices(value: unknown): Choices | null {
  const stored = fields(value);
  const options = list(stored.options).map(fields).flatMap((one): Choice[] => {
    const [label, message, start] = [text(one.label), text(one.message), fields(one.start)];
    const begins = text(fields(one.begins).kind) ? { begins: one.begins as Choice['begins'] } : {};
    const open = text(one.open) ? { open: one.open as Choice['open'] } : {};
    return label && message ? [{ label, message, detail: text(one.detail), start: text(start.how) ? (one.start as Choice['start']) : null, ...begins, ...open }] : [];
  });
  const at = text(stored.at);
  return options.length > 0 ? { prompt: text(stored.prompt), options, ...(at === null ? {} : { at }) } : null;
}

const readWatch = (value: unknown): Watch => {
  const { asked, said } = fields(value);
  return { asked: flag(asked), said: list(said).filter((one) => text(fields(one).set) && text(fields(one).text)) as Watch['said'] };
};

function readActed(value: unknown): Acted | null {
  const { turn, events, board, second } = fields(value);
  return typeof turn === 'number' && typeof events === 'number' && text(board) !== null ? { turn, events, board: board as string, second: text(second) } : null;
}

function readError(value: unknown, cut: string | null): TurnError | null {
  const error = fields(value);
  const message = text(error.message);
  return message && cut !== null && error.retryOf === cut ? { kind: oneOf(error.kind, FAILURES, 'failed'), message, retryOf: cut } : null;
}

/** Without it the thread is sent as if the server had never seen it, and the server says what it has. */
function readCarried(value: unknown): Carried | null {
  const { rev, changed, parts } = fields(value);
  return typeof rev === 'number' && typeof changed === 'number' ? { rev, changed, parts: Object.fromEntries(Object.entries(fields(parts)).filter(([, part]) => text(part) !== null)) as Parts } : null;
}

/** What a browser knows of the threads on the server, besides what is with each of them. */
export interface Heard {
  /** The number of the newest change that it has. Null after a fresh start: what was there before is not brought back. */
  readonly rev: number | null;
  /** Threads that were deleted here, until the server knows. */
  readonly gone: readonly string[];
  /** The name this browser signs with, once it has sent something. */
  readonly me: string | null;
}

export function readHeard(value: unknown): Heard {
  const { rev, gone, me } = fields(value);
  return { rev: rev === null ? null : count(rev), gone: known(list(gone).map(text)), me: text(me) };
}

/** A thread as it was, with how many questions the server had of it, or null when it cannot be read. */
export function readThread(value: unknown): { readonly thread: Thread; readonly turns: number | null } | null {
  const stored = fields(value);
  const id = text(stored.id);
  const read = known(list(stored.boards).map(readBoard));
  const boards = count(stored.version) < BEFORE_LOOKED ? withReviews(read) : read;
  if (!id || boards.length === 0) return null;
  const active = text(stored.active);
  const cut = text(stored.cut);
  const items = known(list(stored.items).map(readItem)).filter((item) => typeof item.local === 'number');
  const session = text(stored.session);
  const [left, right] = list(stored.pair).map(text);
  const thread = makeThread(id, isThreadColor(stored.color) ? stored.color : nextColor([]), boards, {
    name: text(stored.name),
    active: boards.some((board) => board.id === active) ? active! : boards[0]!.id,
    pair: left && right ? [left, right] : null,
    chat: { ...INITIAL_CHAT_STATE, sessionId: session, items, error: readError(stored.error, cut) },
    words: session === null && cut === null ? 'here' : 'kept',
    cut,
    acted: readActed(stored.acted),
    unshared: flag(stored.unshared),
    asked: text(stored.asked),
    draft: text(stored.draft) ?? '',
    choices: readChoices(stored.choices),
    watch: readWatch(stored.watch),
    unread: flag(stored.unread),
    used: count(stored.used),
    hangs: typeof stored.hangs === 'number' ? count(stored.hangs) : null,
    changed: count(stored.changed),
    carried: readCarried(stored.carried),
  });
  return { thread, turns: typeof stored.turns === 'number' ? stored.turns : null };
}

export function readIndex(value: unknown): Index | null {
  const stored = fields(value);
  if (stored.version !== VERSION) return null;
  const library = LIBRARIES.find((view) => view === stored.library) ?? null;
  return {
    version: VERSION,
    order: known(list(stored.order).map(text)),
    active: text(stored.active) ?? '',
    library,
    at: library && text(stored.at),
    draft: text(stored.draft) ?? '',
    visits: count(stored.visits),
  };
}

/** The workspace from its index and its threads. `active` is this window's own, when it had one. */
export function restore(index: Index | null, found: readonly Thread[], fresh: { readonly thread: string; readonly board: string }, now: number, active: string | null = null): Workspace {
  const empty = newWorkspace(fresh.thread, fresh.board, now);
  if (!index || found.length === 0) return empty;
  // A thread that another window opened just now is the last of the order, and not the one to begin with.
  const last = found.reduce((best, thread) => (thread.used > best.used ? thread : best));
  const chosen = [active, index.active].find((id) => found.some((thread) => thread.id === id)) ?? last.id;
  const { library, at, draft, visits } = index;
  return { ...empty, threads: found, active: chosen, library, at, draft, visits: Math.max(visits, last.used) };
}

// ---------- more than one window ----------

/**
 * What another window saved of a thread that is open here too. An answer that is being written here is only whole here,
 * so the conversation stays. When theirs has gone on, its words are read from the server again. Only one window plays a
 * lesson. That the draft goes out when the answer ends is this window's own, and never comes from another. `played` gives
 * the results of a set as this browser has them now.
 */
export function adopt(mine: Thread, { thread, turns }: { readonly thread: Thread; readonly turns: number | null }, played: (set: string) => SetProgress): Thread {
  const boards = thread.boards.map((board) => elsewhere(hold(board), mine.boards.find(({ id }) => id === board.id), played));
  const theirs = { ...thread, boards, later: mine.later };
  // Two that ask at once are one conversation, also for the window that has not heard its id yet.
  const sessionId = mine.chat.sessionId ?? theirs.chat.sessionId;
  if (mine.chat.turn.status !== 'idle') return { ...theirs, chat: mine.chat.sessionId === sessionId ? mine.chat : { ...mine.chat, sessionId }, words: mine.words, cut: theirs.cut && mine.cut, choices: mine.choices };
  const known = keptThread(mine);
  const same = known.session === theirs.chat.sessionId && (turns === null || turns === known.turns) && known.cut === theirs.cut && JSON.stringify(known.items) === JSON.stringify(theirs.chat.items);
  if (same) return { ...theirs, chat: mine.chat, words: mine.words };
  return { ...theirs, chat: { ...theirs.chat, sessionId: theirs.chat.sessionId ?? sessionId }, unread: mine.unread || theirs.unread };
}

/** What a window changes of a thread by itself, besides its boards. The conversation goes by the rules of `adopt`. */
const OWN: readonly Thing[] = ['name', 'color', 'active', 'pair', 'acted', 'unshared', 'asked', 'draft', 'watch', 'used', 'hangs'];

/**
 * `theirs` is what another window saved, as `adopt` gives it, and `mine` has changed since `base`, which is the thread as
 * this window last read or saved it. Each board, and each other thing of the thread, is taken from the window that
 * changed it. What both changed stays as it is here: this window saves next, and the later one counts. What was said here
 * since stands with their words. Gives `theirs` itself when nothing of this window is left to save.
 */
export function withOwn(base: Thread, mine: Thread, theirs: Thread): Thread {
  const [was, here, there] = [base, mine, theirs].map((thread) => partsOf(keptThread(thread), OWN)) as [Parts, Parts, Parts];
  const whose = whoseOf(was, here, there, 'mine');
  const known = new Set([...keptItems(base.chat), ...theirs.chat.items].map((item) => item.id));
  const said = keptItems(mine.chat).filter((item) => !known.has(item.id));
  if (!isLeft(here, there, whose) && said.length === 0) return theirs;
  // What either has from the server is in it, so the next change goes on from the later of the two.
  const [one, other] = [mine.carried, theirs.carried];
  const carried = one && other ? (one.rev > other.rev ? one : other) : (one ?? other);
  const next = { ...joined(mine, theirs, OWN, whose), changed: Math.max(mine.changed, theirs.changed) + 1, carried };
  return said.length > 0 ? { ...next, chat: { ...next.chat, items: withItems(next.chat.items, said) } } : next;
}

/** The order to save: this window's, with the threads others opened since it last looked. */
export function mergeOrder(mine: readonly string[], seen: readonly string[], stored: readonly string[]): readonly string[] {
  return [...mine, ...stored.filter((id) => !seen.includes(id) && !mine.includes(id))];
}

/** This window's threads after another has opened or deleted some. The one on show here stays, and one that is there again needs no Undo. */
export function follow(space: Workspace, seen: readonly string[], stored: readonly string[], thread: (id: string) => Thread | null): Workspace {
  const gone = (id: string) => id !== space.active && seen.includes(id) && !stored.includes(id);
  const added = known(stored.filter((id) => !seen.includes(id) && !space.threads.some((one) => one.id === id)).map(thread));
  const threads = [...space.threads.filter((one) => !gone(one.id)), ...added];
  if (threads.length === space.threads.length && added.length === 0) return space;
  return { ...space, threads, closed: space.closed.filter((one) => !added.some(({ id }) => id === one.id)) };
}
