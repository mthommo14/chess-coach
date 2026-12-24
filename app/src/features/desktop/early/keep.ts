// Writes down what lies on the table as the page goes, so that the next one begins with it before the app is there.
import type { PieceCode } from '@/features/board/pieceSvgs';
import { checkSquare } from '@/features/board/pieces';
import { isFinished } from '@/features/puzzle/puzzleMachine';

import { appearance, wornColor, type PieceSet } from '../appearance';
import { CLASSIC } from '../board/pieceArt';
import { pieceUrl } from '../board/pieces';
import { engine, ENGINE_URL } from '../engine/engine';
import { keepFound } from '../engine/kept';
import type { Hold, Lying, Plan } from '../geometry';
import { table } from '../shell/table/things';
import { viewportNow } from '../shell/viewport';
import { shownFen, shownMove } from '../store/line';
import type { Board, Workspace } from '../store/model';
import { isLoading } from '../store/status';
import { sessionOf } from '../store/subjects';
import { activeThread, boardOnShow, pairOf, tintOf } from '../store/threads';
import { workspace } from '../store/workspace';
import { CODES, keepArt, keptArt } from './art';
import { noteKey, seenIn, sumOf, threadKey, versionOf, type BoardNote, type Note, type Picture } from './note';
import { writePicture } from './picture';

/** A puzzle that is not over begins again before the move that it answers, and the app plays it from there. */
const isPlayed = (board: Board) => {
  const puzzle = sessionOf(board)?.puzzle;
  return puzzle !== undefined && puzzle !== null && !isFinished(puzzle);
};

function boardNote(shown: Board, weighed: boolean): BoardNote {
  const board = isPlayed(shown) ? { ...shown, line: { ...shown.line, moves: [], cursor: 0 } } : shown;
  const fen = isLoading(board) ? null : shownFen(board);
  const last = fen && shownMove(board);
  return { fen, turned: board.orientation === 'black', last: last ? [last.from, last.to] : null, check: fen && checkSquare(fen), weighed };
}

const fileOf = async (set: PieceSet, code: PieceCode) => {
  const answer = await fetch(pieceUrl(set, code));
  if (!answer.ok) throw new Error(`No ${code}`);
  return answer.text();
};

/** Keeps the pieces as they are drawn, once for each set that is chosen and for each version of the app. */
async function keepPieces() {
  const { pieces: set } = appearance();
  const [now, version] = [keptArt(), versionOf()];
  if (version === null || (now?.set === set && now.version === version)) return;
  try {
    const all = set === 'classic' ? Object.entries(CLASSIC) : await Promise.all(CODES.map(async (code) => [code, await fileOf(set, code)] as const));
    if (workspace.isKept()) keepArt({ set, version, drawn: Object.fromEntries(all) });
  } catch {
    // They could not be fetched, and the next page asks again.
  }
}

/** `weighed` is whether the front edge of each board says how the two sides stand. */
function noteOf(space: Workspace, hold: Hold, lying: Lying, weighed: readonly boolean[], at: Pick<Note, 'path' | 'sum'>): Note {
  const thread = activeThread(space);
  const { page = null, two = null, names = false } = lying;
  const pair = two === null ? null : pairOf(thread);
  const on = (id: string | undefined, index: number) => {
    const board = thread.boards.find((one) => one.id === id);
    return board ? boardNote(board, weighed[index] ?? false) : null;
  };
  return {
    ...at,
    thread: thread.id,
    color: wornColor(appearance(), tintOf(space)),
    table: hold === 'table',
    view: page === null ? null : space.library,
    lying: { page, names, two: pair && two },
    board: on(pair?.[0], 0) ?? boardNote(boardOnShow(space), weighed[0] ?? false),
    beside: on(pair?.[1], 1),
    picture: null,
  };
}

/** What the app does not begin with: the moves in place of the talk of a phone, a name that is being changed, a window over it all. */
const PASSES = '.two-tabs > .tab.on:not(:first-child), .rename, dialog[open]';

/** What is seen now, if the app would begin with it again: nothing that was opened for a moment lies over the table. */
function pictureOf({ thread }: Note, { things }: Plan): Picture | null {
  const begins = table.draft(null, { back: null, up: false, list: false, typing: null, finding: null });
  if (JSON.stringify(begins.things) !== JSON.stringify(things) || table.isTaken() || document.querySelector(PASSES)) return null;
  const of = seenIn(thread, viewportNow());
  const drawn = of === null ? null : writePicture(document.querySelector('.app')!);
  return of === null || drawn === null ? null : { of, day: new Date().toDateString(), drawn };
}

/** Somebody who has signed out, or who begins afresh, leaves nothing behind. */
const isLeft = () => !workspace.isKept();

function write() {
  const plan = table.plan();
  const lying = table.lying();
  if (!plan || !lying || isLeft()) return;
  const space = workspace.get();
  keepFound(ENGINE_URL, engine.get().found, [boardOnShow(space), ...activeThread(space).boards].map(shownFen));
  const weighed = [...document.querySelectorAll('.app > .stage')].map((stage) => stage.querySelector('.edge.weighed') !== null);
  const keep = (note: Note) => window.localStorage.setItem(noteKey(), JSON.stringify(note));
  try {
    const sum = sumOf(window.localStorage.getItem(threadKey(activeThread(space).id)) ?? '');
    const note = noteOf(space, plan.hold, lying, weighed, { path: window.location.pathname, sum });
    // First without the picture, which is a hundred times as long: the room may be too small for it.
    keep(note);
    const picture = pictureOf(note, plan);
    if (picture) keep({ ...note, picture });
  } catch {
    // The room is full or closed. The next page begins with what there was room for.
  }
}

const PIECES_MS = 3000;
/** After a change the app is compared this much later, and when nothing has changed for so long nothing more is coming. */
const LOOK_MS = 40;
const QUIET_MS = 300;

/**
 * The page as it was left lies over the app until that shows the same, so that nobody sees it on its way there. When
 * something is otherwise than it was, that is seen as soon as the app has it.
 */
function giveWay(): () => void {
  const { firstScreen } = window;
  const app = document.querySelector('.app');
  if (!firstScreen || !app) return () => undefined;
  let look: ReturnType<typeof setTimeout> | undefined;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    watch.disconnect();
    clearTimeout(look);
    clearTimeout(quiet);
  };
  const over = () => {
    end();
    firstScreen.give();
  };
  /** How far down a page of the library was. The app opens it at its top, and one that is only loaded again stays there. */
  const down = Number(document.querySelector<HTMLElement>('#first-screen .leaf .scroll')?.dataset.top ?? 0);
  const goDown = () => {
    const page = app.querySelector('.leaf .scroll');
    // Until all of it is there it is not long enough, and once somebody has touched it, it is theirs. Its parts find their
    // size after they are there, and the browser goes along with them, so it is done as often as it is looked at.
    if (down > 0 && page && !page.querySelector('.skeleton') && window.firstScreen === firstScreen) page.scrollTop = down;
  };
  const isSame = () => {
    goDown();
    return writePicture(app) === firstScreen.drawn;
  };
  /** An answer is still to come, or a move that the app plays by itself. */
  const isComing = () => {
    const phase = sessionOf(boardOnShow(workspace.get()))?.puzzle?.phase;
    return app.querySelector('.skeleton') !== null || phase === 'intro' || phase === 'replying';
  };
  const wait = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => !isComing() && over(), QUIET_MS);
  };
  const watch = new MutationObserver((changes) => {
    look ??= setTimeout(() => {
      look = undefined;
      if (isSame()) over();
    }, LOOK_MS);
    // A number that goes on counting is nothing that comes.
    if (changes.some(({ type }) => type === 'childList')) wait();
  });
  if (isSame()) {
    firstScreen.give();
    return () => undefined;
  }
  watch.observe(app, { subtree: true, childList: true, characterData: true, attributes: true });
  wait();
  return end;
}

/** For as long as the app is on show. The store writes the threads down first, as it was there first. */
export function keepFirstScreen(): () => void {
  let isGone = false;
  let end = () => undefined as void;
  // The first screen hears that the app stands when the script is done. An app that draws itself twice in one go, as it does
  // on a page of the library, is here before that.
  void Promise.resolve().then(() => {
    if (!isGone) end = giveWay();
  });
  const onHidden = () => {
    if (document.visibilityState !== 'hidden') return;
    write();
    void keepPieces();
  };
  window.addEventListener('pagehide', write);
  document.addEventListener('visibilitychange', onHidden);
  // Not in the first moments, when there is enough to do.
  const timer = setTimeout(() => void keepPieces(), PIECES_MS);
  return () => {
    isGone = true;
    end();
    clearTimeout(timer);
    window.removeEventListener('pagehide', write);
    document.removeEventListener('visibilitychange', onHidden);
  };
}
