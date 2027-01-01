// Everything a press can do. The rules are in the store's pure functions; this is where they meet the server, the clock
// and the player's settings. All of it is about the thread and the board on show, unless it names another.
import { Chess } from 'chess.js';

import { api } from '@/api/client';
import { serverNow } from '@/api/server';
import { isHosted } from '@/api/site';
import type { AiGameRequest, AiPlayers, BoardEvent, ChatSummary, Color, GameReview, GameSummary, Heard, Lesson, LessonLine, LineMove, Move, Picture, WalkHow, WalkRequest, WrongMoveAnswer } from '@/api/types';
import { submitDrill } from '@/features/puzzle/attemptQueue';
import { samePlace } from '@/features/puzzle/session';
import { localId } from '@/lib/ids';

import { setAppearance } from '../appearance';
import { canLookThrough, keepGame, lookedAt, lookedThrough } from '../board/play/kept';
import { drawnNow, withoutLast } from '../board/hand';
import { focusBoard } from '../board/play/open';
import { keep } from '../board/play/playing';
import { positionIn } from '../board/play/setup';
import { lineIn } from '../coach/moves';
import { CLUE, withoutLateClue } from '../coach/late';
import { gamesIn, gamesWords } from '../coach/pasted';
import { isAboutShown } from '../coach/typed';
import { answerCoach, askIn, askLater, deleteAway, deleteWords, hearIn, renameAway, retryIn, shareName, stopIn } from '../coach/turns';
import { drillTurn, type Drill } from '../drill';
import { engine } from '../engine/engine';
import { followJob } from '../jobs';
import { sidesIn } from '../library/ai/sides';
import { gamesHere } from '../library/games/here';
import { reducedMotion } from '../motion';
import { invalidate, peek, readOnce, reload } from '../resource';
import { judge, makeShow, outOf, pauseShow, playShow, retryMove, showEvent as laidOver, startShow, startTrial, tellBetter, triedFirst } from '../store/layers';
import { fenIn, withoutFen } from '../store/fen';
import { endFen, go, hold, lineFrom, run, shownFen, step } from '../store/line';
import { freeBoard, other, PLAY, START_FEN, type Board, type Choice, type Drawn, type LibraryView, type Opponent, type PlaySubject, type Show, type Thread } from '../store/model';
import { move } from '../store/moves';
import { colorAway, rowsOf, titleAway } from '../store/names';
import { clockOff, gameFrom, gameId, hasMoved, isAgainst, hinted, isGame, isPlaying, isTwo, leadOf, letStand, playAgain as again, playFen, positionBoard, resign as resigned, takeBack as takenBack } from '../store/play';
import { isBeforeQuestion } from '../store/soFar';
import { leftAfter } from '../store/standing';
import { actOnPuzzle, aiBoard, aiTitle, answerWhole, backToGame, beginDrill, chooseBranch, drillHelp, drillOf, gameBoard, gameLoaded, isMyAiMove, lessonBoard, lessonLoaded, missOf, noteTry, openPuzzle, playedBoard, playOn, playSetAgain, puzzleAgain, sessionOf, setBoard, wantsMore } from '../store/subjects';
import * as threads from '../store/threads';
import { phaseOf, walkBoard, walkToCome } from '../store/walk';
import { newId, workspace } from '../store/workspace';
import { showToast } from '../toast';
import { putAiGame } from './aiGames';
import { setAside } from './aside';
import { beginIn } from './begins';
import { missKey, moreKey } from './data';
import { bestShow, missShow, replyShow, solutionShow, triedShow } from './shows';
import { goWalk, helpInWalk, messageOf, nextInWalk, showWalk, tell, tryInWalk } from './walks';

const { change, update } = workspace;
const newThreadId = () => localId('t');
const now = () => Date.now();
const failed = (error: unknown) => showToast(messageOf(error), { tone: 'error' });

/** A demonstration starts by itself, unless the player wants less movement: then each step waits for a press. */
const plays = () => !reducedMotion();

// ---------- threads ----------

export const newThread = () => update((space) => threads.newThread(space, { thread: newThreadId(), board: newId() }, now()));

/** What a conversation that was begun somewhere else is about, as a board. */
function boardOfChat(chat: ChatSummary): Board {
  const { about, board } = chat;
  const id = newId();
  const fen = board?.fen ?? START_FEN;
  const title = titleAway(chat);
  switch (about?.kind) {
    case 'game':
      return gameBoard(id, { id: about.id, outcome: 'drew', color: board?.orientation ?? 'white' });
    case 'ai_game':
      return aiBoard(id, { id: about.id, title });
    case 'puzzles':
      return setBoard(id, about.id, about.title);
    case 'lesson':
      return lessonBoard(id, { id: about.id, side: board?.orientation });
    case 'walk':
      return walkBoard(id, { id: about.id, title });
    default:
      return positionBoard(id, fen, board ? { orientation: board.orientation, side: board.orientation } : {});
  }
}

/** Brings a thread that only the server knows into this browser, and gives its id here. Any other is here already. */
export function bringHere(id: string): string {
  const space = workspace.get();
  const chat = threads.threadOf(space, id) ? null : space.known.find((one) => one.session_id === id);
  if (!chat) return id;
  // Every device that opens the conversation makes the same thread of it.
  const made = `t_${chat.session_id}`;
  const base = threads.makeThread(made, colorAway(chat, space.threads), [boardOfChat(chat)], { name: chat.name, asked: chat.message || null, words: 'kept', used: Date.parse(chat.used_at) });
  const thread: Thread = { ...base, chat: { ...base.chat, sessionId: chat.session_id } };
  update((before) => ({ ...before, threads: [...before.threads, thread] }));
  return made;
}

export function openThread(id: string) {
  const here = bringHere(id);
  update((before) => threads.openThread(before, here));
}

/** The thread above or below in the list. */
export function stepThread(delta: number) {
  const rows = rowsOf(workspace.get());
  const at = rows.findIndex((row) => row.id === workspace.get().active);
  const next = rows[at + delta];
  if (next) openThread(next.id);
}

export function renameThread(id: string, name: string) {
  if (!workspace.thread(id)) return renameAway(id, name.trim() || null);
  update((space) => threads.renameThread(space, id, name));
  shareName(id);
}

export function deleteThread(id: string) {
  const thread = workspace.thread(id);
  if (!thread) return deleteAway(id);
  stopIn(id);
  // Taken back, one that was not open comes back to its place and leaves the player where they are.
  const wasOpen = workspace.active().id === id;
  const show = (there: boolean) => update((space) => (there ? threads.reopenThread(space, id, wasOpen) : threads.closeThread(space, id, { thread: newThreadId(), board: newId() }, now())));
  // One that nothing happened in is no loss.
  if (threads.isUntouched(thread)) return show(false);
  showToast('Deleted.', { action: { label: 'Undo', run: deleteWords(thread, show) } });
}

// ---------- the boards of a thread ----------

export const showBoard = (id: string) => update((space) => threads.showBoard(space, id));

/** What an open page shows becomes a thread as soon as something is done with it, and any page gives way to the thread. */
const settle = () => update((space) => threads.takeLook(space, newThreadId(), now()));

/** A lesson goes on in its thread, also when the page of lessons only shows it. The id is that of its board there. */
function lessonGoesOn(): string {
  const { subject } = workspace.onShow();
  if (threads.isLooking(workspace.get())) {
    settle();
    // What the step says belongs in the new thread too.
    if (subject.kind === 'walk' && subject.walk) showWalk(workspace.onShow().id, subject.walk);
  }
  return workspace.onShow().id;
}

function addToThread(board: Board) {
  // It has nothing to do with what a page of the library shows beside its words.
  if (workspace.get().library === null) settle();
  else update((space) => threads.newThread(space, { thread: newThreadId(), board: newId() }, now()));
  update((space) => threads.touch(threads.addBoard(space, space.active, board), space.active, now()));
}

export function addBoard(from: 'same' | 'start') {
  const { orientation, side } = workspace.onShow();
  const fen = shownFen(workspace.onShow());
  addToThread(from === 'same' ? positionBoard(newId(), fen, { orientation, side }) : freeBoard(newId()));
}

/** A game with its moves, from its start. Null when it is none. */
function pastedGame(pgn: string): Board | null {
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    const moves = chess.history({ verbose: true });
    if (moves.length === 0) return null;
    const { White: white, Black: black } = chess.getHeaders();
    const start = positionIn(moves[0]!.before);
    if (start === null) return null;
    const line = lineFrom(start, moves.map((one) => ({ uci: one.lan })), 'engine');
    const known = (name: string | undefined) => (name && !/^\?*$/.test(name) ? name : null);
    const label = known(white) && known(black) ? `${white} against ${black}` : 'A pasted game';
    return positionBoard(newId(), line.start, { subject: { ...PLAY, label, pasted: chess.pgn() }, line: { ...line, cursor: 0 }, side: 'white', orientation: 'white' });
  } catch {
    return null;
  }
}

/** Of a whole collection only the first, or nobody finds anything among the boards. */
const MOST_PASTED = 6;

/** A position that was pasted, or a game or several, each on a board of its own. False when it is neither, or cannot be so. */
export function pasteBoard(text: string): boolean {
  const position = positionIn(text);
  if (position !== null) {
    addToThread(positionBoard(newId(), position));
    return true;
  }
  const texts = gamesIn(text.trim());
  const games = texts.flatMap((text) => pastedGame(text) ?? []);
  const shown = games.slice(0, MOST_PASTED);
  if (shown.length === 0) return false;
  shown.forEach(addToThread);
  showBoard(shown[0]!.id);
  const words = gamesWords(texts.length, games.length, shown.length);
  if (words) showToast(words);
  return true;
}

export const renameBoard = (id: string, name: string) => update((space) => threads.renameBoard(space, id, name));
export function closeBoard(id: string) {
  const home = threads.homeOf(workspace.get(), id);
  const board = home?.boards.find((one) => one.id === id);
  if (!home || !board || home.boards.length < 2) return;
  update((space) => threads.closeBoard(space, id));
  if (threads.isBlank(board)) return;
  // It hangs again where it hung, and is on show again if it was.
  const at = home.boards.indexOf(board);
  const undo = () =>
    update((space) => {
      const on = threads.threadOf(space, home.id)?.active;
      const back = threads.moveBoard(threads.addBoard(space, home.id, board), id, at);
      return home.active === id || on === undefined ? back : threads.showBoard(back, on);
    });
  // A game against Stockfish that is over is listed under Games from its board. Among all the boards one of another thread
  // can go, and that is said here as well.
  showToast(gamesHere([{ ...home, boards: [board] }]).length > 0 ? 'Closed, and gone from Games.' : 'Closed.', { of: home.id === workspace.active().id ? home.id : null, action: { label: 'Undo', run: undo } });
}

// ---------- opening something, in the thread that has it already or in a new one ----------

const open = (...boards: readonly Board[]) => update((space) => threads.openSubject(space, newThreadId(), boards, now()));

export function openGame(game: Parameters<typeof gameBoard>[1] & Pick<GameSummary, 'id'>, ply?: number) {
  const known = peek<GameReview>(`game:${game.id}`);
  const board = gameBoard(newId(), game);
  open(known ? gameLoaded(board, known, ply) : board);
  if (ply === undefined) return;
  // One that was open already goes there now, and one whose moves are still on their way as soon as it has them.
  const { id, subject } = workspace.onShow();
  if (subject.kind === 'game' && subject.ready) goTo(ply);
  else void readOnce(`game:${game.id}`, () => api.game(game.id)).then((review) => change((now) => gameLoaded(now, review, ply), id), () => undefined);
}

/** One that was pasted, with its moves, while Stockfish has yet to look at it. */
export const openPlayed = (game: Parameters<typeof playedBoard>[1], start: string, moves: readonly Move[]) => open(playedBoard(newId(), game, start, moves));

export const openSet = (set: { readonly id: string; readonly title?: string | null }) => open(setBoard(newId(), set.id, set.title ?? null));
/** A puzzle that has no set yet. When the page shows it already, it stays on its board. */
export function beginPuzzle(board: Board) {
  const space = workspace.get();
  const [seen, next] = [threads.boardOnShow(space).subject, board.subject];
  if (threads.isLooking(space) && seen.kind === 'puzzles' && next.kind === 'puzzles' && seen.id === next.id) settle();
  else open(board);
}
export const openLesson = (lesson: Parameters<typeof lessonBoard>[1]) => open(lessonBoard(newId(), lesson));
export const openAiGame = (id: string, title: string) => open(aiBoard(newId(), { id, title }));
/** A lesson that was left half way, where it was. */
export const openWalk = (id: string, title: string) => open(walkBoard(newId(), { id, title }));

/** A game against Stockfish, from the start or from a position. */
export const playStockfish = ({ fen, color, opponent = 'near', title, goal }: { readonly fen?: string; readonly color?: Color; readonly opponent?: Opponent; readonly title?: string; readonly goal?: PlaySubject['goal'] } = {}) =>
  startGame({ ...gameFrom(newId(), { fen, color, title, goal }), opponent });

/** Any game that begins now, in a thread of its own. */
export const startGame = (board: Board) => update((space) => threads.startThread(space, newThreadId(), { boards: [board], active: board.id }, now()));

export const HOW_ASKED = 'How would you like it?';
export const HOW: readonly { readonly how: WalkHow; readonly label: string; readonly message: string }[] = [
  { how: 'together', label: 'Walk through it together', message: 'Walk me through it together.' },
  { how: 'you_play', label: 'Let me play the moves', message: 'Let me play the moves.' },
  { how: 'watch', label: 'Play it for me', message: 'Play it for me.' },
];

const mine = (text: string) => ({ kind: 'user', id: localId('u'), text, createdAt: new Date().toISOString() }) as const;

export type LessonSource = Pick<WalkRequest, 'note' | 'opening' | 'line' | 'step'>;
/** What the lesson is about, which stays on the board until its first step comes. */
export type Position = Pick<Picture, 'fen' | 'orientation'>;

/** What the open page has on its board. */
function lookedAtNow(): Position {
  const board = workspace.onShow();
  return threads.isLooking(workspace.get()) ? { fen: shownFen(board), orientation: board.orientation } : { fen: START_FEN, orientation: 'white' };
}

/** A lesson on the board, in a thread of its own. `library/teach.tsx` asks how it should go, where it was asked for. */
export function teach(source: LessonSource, title: string, how: WalkHow, about: Position = lookedAtNow()) {
  const board = walkToCome(newId(), title, about);
  const asked = source.opening || /^The /.test(title) ? `Teach me the ${title.replace(/^The /, '')}` : `Teach me this: ${title}`;
  update((space) => threads.startThread(space, newThreadId(), { boards: [board], active: board.id }, now(), { asked }));
  const { id } = workspace.active();
  const options = HOW.map((one) => ({ label: one.label, message: one.message, detail: null, start: { ...source, how: one.how } }));
  tell(id, [mine(asked)], { choices: null });
  // When it cannot begin, the ways are offered again in the thread.
  void beginIn(id, options.find(({ start }) => start.how === how)!, { prompt: HOW_ASKED, options });
}

// ---------- the library ----------

export const visit = (view: LibraryView, at: string | null = null) => update((space) => threads.openLibrary(space, view, at));
/** To where the player says what they are called on Chess.com or Lichess. */
export const toAccount = () => visit('you', isHosted() ? 'account' : 'change');
export const leaveLibrary = () => update(threads.closeLibrary);
export const lookAt = (boards: readonly Board[], active?: string) => update((space) => threads.lookAt(space, boards, active));
export const lookAway = () => update(threads.lookAway);

// ---------- on the board ----------

/** A note asks for a move on its page and says there what it does, so whoever plays it goes on reading. */
const asksOnPage = ({ subject }: Board) => subject.kind === 'note' && subject.answer !== null;

/** A move by the player, whatever it means there. `on` is a board that lies on the table, and otherwise it is the one on show. */
export function playOnBoard(uci: string, on: string = workspace.onShow().id) {
  if (threads.isLooking(workspace.get()) && asksOnPage(workspace.onShow())) return change((board) => move(board, uci, now()));
  const seen = shownFen(workspace.board(on) ?? workspace.onShow());
  if (workspace.onShow().subject.kind === 'walk') lessonGoesOn();
  else settle();
  // A page that gave way to the thread can have led to a board that was there already, and that can stand somewhere else.
  const before = workspace.board(on) ?? workspace.onShow();
  if (!samePlace(shownFen(before), seen)) return;
  const { id } = before;
  const drilled = drillOf(before);
  if (drilled && !before.trial && drillTurn(drilled) === 'you' && before.line.cursor === before.line.moves.length) {
    changeDrill((board) => move(board, uci, now()), id);
    return;
  }
  const answers = isMyAiMove(before) && !before.trial && !before.show;
  change((board) => move(board, uci, now()), id);
  const after = workspace.board(id)!;
  if (after.line === before.line && after.trial === before.trial && after.subject === before.subject) return;
  update((space) => threads.touch(space, space.active, now()));
  if (phaseOf(after) === 'looking' && after.line !== before.line) void tryInWalk(id);
  else if (answers && after.line !== before.line) playInAiGame(id, uci);
  else if (after.trial) sendTry(id, after.trial.line.cursor);
}

/** Only the first move tried is an answer to anything. */
function sendTry(id: string, cursor: number) {
  const { trial, subject } = workspace.board(id)!;
  if (!trial || trial.line.moves.length !== trial.lead + 1 || cursor !== trial.lead + 1) return;
  if (trial.find) answerCoach(id);
  else if (trial.retryOf !== null && subject.kind === 'game') {
    api.tryMove(subject.id, trial.retryOf, triedFirst(trial)!.uci).then(
      (judged) => change((board) => judge(board, judged), id),
      // Stockfish in the browser still says what the move is worth.
      () => undefined,
    );
  }
}

/** Along the line on the board. In a lesson the end of a step leads to the next one, and its start to the one before. */
export function stepBy(delta: 1 | -1) {
  const board = workspace.onShow();
  if (!board.trial && !board.show && board.subject.kind === 'walk') {
    const { cursor, moves } = board.line;
    if (delta === 1 && cursor === moves.length) return nextInWalk(lessonGoesOn());
    if (delta === -1 && cursor === 0) return void goWalk(lessonGoesOn(), { to: 'back' });
  }
  change((it) => step(it, delta));
}

export const stepTo = (ply: number) => change((board) => go(board, ply));
export const toStart = () => stepTo(0);
export const toEnd = () => stepTo(Number.MAX_SAFE_INTEGER);
/** A move of the board's own line, out of any layer. */
export const goTo = (ply: number) => change((board) => go({ ...board, trial: null, show: null, retry: null }, ply));

/** Out of what is laid over the board, one thing at a time. */
export const goBack = () => change(outOf);

/** Stops whatever plays by itself. */
export function pause() {
  const { subject } = workspace.onShow();
  change((board) => answerWhole(hold(pauseShow(board)), now()));
  if (subject.kind === 'ai' && subject.status === 'playing') void tellAiGame(subject.id, 'pause');
}

/** On with it, from where it was stopped. A game that is over is played through, one move after another. */
export function goOn() {
  const { subject, show, trial } = workspace.onShow();
  if (show) return change(playShow);
  if (trial) return goBack();
  if (subject.kind === 'walk') return nextInWalk(lessonGoesOn());
  if (subject.kind === 'ai' && subject.status === 'paused') return void tellAiGame(subject.id, 'resume');
  if (subject.kind === 'game' || subject.kind === 'ai') change(run);
}

/** "Let me play": the pieces are the player's, over whatever was going on. */
export const takePieces = () => change((board) => startTrial(board));

export const goPart = (part: string) => goWalk(lessonGoesOn(), { part });
export const flip = () => change((board) => ({ ...board, orientation: other(board.orientation) }));
/** Arrows and squares of the player's own, on the position on the board. */
export const draw = (drawn: Drawn) => change((board) => ({ ...board, drawn: drawn.strokes.length > 0 ? drawn : null }));
/** Takes the last of them back. False when nothing is drawn. */
export function rubOut(): boolean {
  const drawn = drawnNow(workspace.onShow());
  if (drawn) draw({ ...drawn, strokes: withoutLast(drawn.strokes) });
  return drawn !== null;
}
export const retry = (ply: number) => change((board) => retryMove(board, ply));

// ---------- puzzles, drills and questions ----------

/** What is shown of the answer is shown on the question, also to who is looking at the game before it. */
const puzzleAct = (type: 'reveal' | 'hint') => change((board) => actOnPuzzle(isBeforeQuestion(board) ? go(board, board.line.moves.length) : board, type === 'hint' ? { type } : { type, now: now() }));

/** The review of the game on a board, once it has been read. */
const reviewOf = ({ subject }: Board) => (subject.kind === 'game' ? peek<GameReview>(`game:${subject.id}`) : null);

/** The move that is asked for on this board, where the app knows it without asking anybody. */
function wanted(board: Board): string | null {
  const { subject, retry: ply } = board;
  if (board.trial?.find) return board.trial.find.answers[0]?.uci ?? null;
  if (subject.kind === 'note') return subject.answer?.uci ?? null;
  const drill = drillOf(board);
  if (drill) return drillTurn(drill) === 'you' ? drill.line.moves[drill.at]!.uci : null;
  return ply === null ? null : (reviewOf(board)?.moves[ply - 1]?.best_line[0]?.uci ?? null);
}

/**
 * The last hint in a game, and until it is there what ends the search for it. Asked again, Stockfish can like another move
 * as much, and the second hint has to go with the first.
 */
let hinting: { readonly id: string; readonly fen: string; readonly uci: string } | { readonly id: string; readonly fen: string; readonly stop: () => void } | null = null;

/** What Stockfish would play in the game on a board, once it is asked for and once more for where the piece goes. */
function hintInGame(id: string, fen: string) {
  const tell = (uci: string) => change((board) => hinted(board, fen, uci), id);
  if (hinting?.fen === fen) {
    if ('uci' in hinting) return tell(hinting.uci);
    if (hinting.id === id) return;
  }
  if (hinting && 'stop' in hinting) hinting.stop();
  const cancel = engine.play({ fen, last: null, step: null }, (uci) => {
    leave();
    hinting = { id, fen, uci };
    tell(uci);
  });
  const stop = () => {
    cancel();
    leave();
    hinting = null;
  };
  // Stockfish does one thing after another, so once the player has moved the hint would only keep its answer waiting.
  const leave = workspace.subscribe(() => {
    const board = workspace.board(id);
    if (!board || playFen(board) !== fen) stop();
  });
  hinting = { id, fen, stop };
}

/** Marks the piece to move, on the position it is for. */
const mark = (id: string, fen: string, uci: string) =>
  change((board) => (shownFen(board) === fen ? { ...board, clue: { fen, arrows: [], squares: [uci.slice(0, 2)] } } : board), id);

/** The piece to move, after the server's clue in a puzzle, or that clue alone in a lesson. Against Stockfish it is what Stockfish would play, the piece first. */
export function hint() {
  const board = workspace.onShow();
  const { subject, id } = board;
  if (subject.kind === 'walk') return void helpInWalk(lessonGoesOn(), false);
  if (subject.kind === 'puzzles') {
    // What to look for comes first, in words, and the piece after it. Without the server there are no words.
    const puzzle = sessionOf(board)?.puzzle;
    const clued = !puzzle || puzzle.clued || puzzle.hintSquare !== null || serverNow().away;
    if (clued || !ask(CLUE)) puzzleAct('hint');
    return;
  }
  const fen = shownFen(board);
  const move = wanted(board);
  if (move) mark(id, fen, move);
  else if (isPlaying(board) && fen === playFen(board)) hintInGame(id, fen);
}

/** The answer itself. */
export function showMe() {
  const board = workspace.onShow();
  const { subject, id, retry: ply } = board;
  if (subject.kind === 'walk') return void helpInWalk(lessonGoesOn(), true);
  if (subject.kind === 'puzzles') return puzzleAct('reveal');
  if (subject.kind === 'note' && subject.answer) return change((now_) => noteTry(now_, subject.answer!.uci), id);
  if (drillOf(board)) return changeDrill(drillHelp, id);
  if (ply !== null) showBest(ply);
}

export function skip() {
  const { subject } = workspace.onShow();
  if (subject.kind === 'walk') nextInWalk(lessonGoesOn());
  // Skipped is gone past: the answer is not told, and the next one is there.
  else toPuzzle((board) => openPuzzle(actOnPuzzle(board, { type: 'skip', now: now() }), (sessionOf(board)?.index ?? 0) + 1, now()));
}

function toPuzzle(how: (board: Board) => Board) {
  const before = asItStands();
  change(how);
  if (isPlaying(before) && !isPlaying(workspace.onShow())) gameLeft(before);
  workspace.changeThread(withoutLateClue);
}
/** The game that went on from a puzzle has given way to another puzzle. It is kept like any that is left, and stays in the thread, over or not. */
function gameLeft(game: Board) {
  keep(game);
  const kept = setAside(game);
  if (kept === null && (!isGame(game) || !hasMoved(game))) return;
  showToast('You left your game.', { short: 'Left your game', of: workspace.active().id, action: { label: 'Undo', run: () => putBackOn(game.id, kept, (board) => backToGame(board, game)) } });
}
export const openPuzzleAt = (index: number) => toPuzzle((board) => openPuzzle(board, index, now()));
export function nextPuzzle() {
  // Its answer can still be playing, and the puzzle counts as shown all the same.
  change((board) => answerWhole(board, now()));
  const board = workspace.onShow();
  const session = sessionOf(board);
  const wants = wantsMore(board);
  // The next one was asked for already, and has not come.
  if (wants && !session?.puzzle) reload(moreKey(wants));
  else openPuzzleAt((session?.index ?? 0) + 1);
}
/** From a puzzle that is over the player goes on against Stockfish. A good move that was not the answer ends it for that. */
export const keepPlaying = () => change((board) => playOn(actOnPuzzle(board, { type: 'keep', now: now() }), newId()));
/** It is taken back, which is no mistake, and the better one is looked for. */
export const findBetter = () => change((board) => actOnPuzzle(go(board, board.line.moves.length), { type: 'better' }));

/** The puzzle on the board once more, the whole set when it is over, or the move of the game on the board. */
export function tryAgain() {
  const { subject, line } = workspace.onShow();
  if (subject.kind === 'game') return retry(line.cursor);
  change((board) => (sessionOf(board)?.puzzle ? puzzleAgain(board, now()) : playSetAgain(board, now())));
}

/** Applies a rule to a lesson's drill, and sends the result when that finished it. */
export function changeDrill(how: (board: Board) => Board, id: string) {
  const before = workspace.board(id);
  change(how, id);
  const after = workspace.board(id);
  if (!before || after?.subject.kind !== 'lesson') return;
  const [was, is] = [drillOf(before), drillOf(after)];
  if (was && is && drillTurn(was) !== 'done' && drillTurn(is) === 'done') sendDrill(after.subject.id, is);
}

function sendDrill(lesson: string, drill: Drill) {
  void submitDrill({ lesson_id: lesson, line_id: drill.line.id, mistakes: drill.mistakes, completed: true });
}

export const drillLine = (line: LessonLine) => change((board) => beginDrill(board, line));
/** Another line of the lesson on the board, to read. */
export const showLine = (lesson: Lesson, line: LessonLine) => change((board) => chooseBranch(board, lesson, line));

/** A line of a lesson that has been read, from memory, in the lesson's own thread. */
export function drillLesson(lesson: Lesson, line: LessonLine) {
  openLesson(lesson);
  change((board) => beginDrill(chooseBranch(lessonLoaded(board, lesson, line), lesson, line), line));
}

// ---------- against Stockfish ----------

/** Whoever was to move has used their time all the same. */
export const takeBack = () => change((board) => takenBack(clockOff(board, now())));
/** The move stays, though it loses a piece. */
export const leaveIt = () => change(letStand);

/** The same setting as "Speaks up" under You, so that it holds for the next game too. */
export function noWarnings() {
  setAppearance({ speaksUp: false });
  leaveIt();
  showToast('The coach no longer speaks up by itself. You can change that under You.', { action: { label: 'Undo', run: () => setAppearance({ speaksUp: true }) } });
}

/** The board on show as it is, to come back to. Until then the clock of its game stands. */
const asItStands = () => clockOff(workspace.onShow(), now());

export function resign() {
  const before = asItStands();
  if (!isGame(before)) return;
  change(resigned);
  showToast(isTwo(before) ? 'The game is over.' : 'You gave up.', { of: workspace.active().id, action: { label: 'Undo', run: () => change(() => before, before.id) } });
}

/** The same position against Stockfish once more, with the same side or the other one, or the same line of a drill. The game before hangs beside it. */
export function playAgain(side?: Color) {
  const before = asItStands();
  const drill = drillOf(before);
  if (drill) return drillLine(drill.line);
  const game = newId();
  const kept = setAside(before);
  change((board) => again(board, game, side));
  if (before.line.moves.length === 0 || !(isAgainst(before) || isTwo(before))) return;
  const thread = workspace.active();
  // Between what was said of the last game and what will be said of this one.
  if (thread.chat.items.length > 0) tell(thread.id, [{ kind: 'notice', id: game, text: 'A new game.', createdAt: new Date().toISOString() }]);
  showToast('A new game.', { of: thread.id, action: { label: 'Undo', run: () => backTo(before, thread.id, game, kept) } });
}

/** `how` brings a game back to its board, and where it was set aside it no longer hangs beside that. Who looked at it there goes with it. */
function putBackOn(board: string, kept: string | null, how: (board: Board) => Board) {
  if (kept !== null)
    update((space) => {
      const closed = threads.closeBoard(space, kept);
      return threads.homeOf(space, kept)?.active === kept ? threads.showBoard(closed, board) : closed;
    });
  change(how, board);
}

/** The game before is on its board again, and nothing in the talk says that another one began. */
function backTo(before: Board, thread: string, game: string, kept: string | null) {
  putBackOn(before.id, kept, () => before);
  workspace.changeThread((now) => ({ ...now, chat: { ...now.chat, items: now.chat.items.filter(({ id }) => id !== game) } }), thread);
}

/**
 * The game that is over, from its first move, or from the good move of a puzzle that it goes on from. The browser's own
 * Stockfish says what each move is worth, and where a whole game can be looked at, a board with the moves that turned it
 * comes beside this one. The hosted copy looks at no practice games, and says so.
 */
export async function goThroughIt() {
  const board = workspace.onShow();
  const { id: thread } = workspace.active();
  stepTo(leadOf(board));
  if (!canLookThrough(board)) return;
  if (isHosted()) return showToast('Practice games are not analysed on this site. You can still step through it.', { short: 'Practice games are not analysed here', of: thread });
  const { opponent, outcome } = lookedAt(board);
  try {
    const { id, job } = await api.keepGame(keepGame(board, new Date()));
    followJob(job, isTwo(board) ? 'your game' : `your game against ${opponent}`);
    const { start, moves } = lookedThrough(board);
    const review = playedBoard(newId(), { id, outcome, color: board.side, opponent }, start, moves);
    // Another game can have begun on its board in the meantime, and then the one that is over hangs beside it.
    const played = workspace.thread(thread)?.boards.find((one) => isPlaying(one) && gameId(one) === gameId(board))?.id ?? board.id;
    change((one) => (one.subject.kind === 'play' ? { ...one, subject: { ...one.subject, looked: id } } : one), played);
    update((space) => threads.putBoardAfter(space, thread, played, { ...review, name: 'The game again' }));
    focusBoard();
  } catch (error) {
    failed(error);
  }
}

// ---------- AI games ----------

/** False when it could not be done, and then the player has been told why. */
export async function tellAiGame(id: string, what: 'pause' | 'resume' | 'stop'): Promise<boolean> {
  try {
    putAiGame(await api.tellAiGame(id, what));
    return true;
  } catch (error) {
    failed(error);
    return false;
  }
}

/** The game on the board ends where it stands, and Stockfish looks at what was played. */
export function endAiGame() {
  const { subject } = workspace.onShow();
  if (subject.kind === 'ai') void tellAiGame(subject.id, 'stop');
}

/** False when it did not begin, and then the player has been told why. */
export async function startAiGame(request: AiGameRequest): Promise<boolean> {
  try {
    const game = await api.startAiGame(request);
    invalidate('ai-games');
    openAiGame(game.id, aiTitle(game));
    return true;
  } catch (error) {
    failed(error);
    return false;
  }
}

/** "Opus 5.6 against Stockfish 8", typed on the page of AI games, puts the two there, ready to start: the coach cannot start a game. */
function pairUp(words: string): boolean {
  const sides = sidesIn(words, peek<AiPlayers>('ai-players')?.players ?? []);
  if (sides) update((space) => ({ ...threads.openLibrary(space, 'ai', `${sides.white} ${sides.black}`), draft: '' }));
  return sides !== null;
}

/** Sends the move that is on the board already. */
function playInAiGame(id: string, uci: string) {
  const { subject, line } = workspace.board(id)!;
  if (subject.kind !== 'ai') return;
  api.moveInAiGame(subject.id, uci, line.moves.length - 1).then(
    (game) => putAiGame(game),
    (error: unknown) => {
      failed(error);
      const before = line.moves.slice(0, -1);
      // It was not taken, so the board goes back to what it was, and then to what the server has.
      change((board) => ({ ...board, line: { ...line, moves: before, cursor: before.length }, subject: { ...subject, status: 'your_move' } }), id);
      api.aiGame(subject.id).then((game) => putAiGame(game, true), () => undefined);
    },
  );
}

/** A new game from the move on the board, with the player on one side. The first stays as it is, and waits if it was going on. */
export async function takeSide(color: Color) {
  const { subject, line } = workspace.onShow();
  if (subject.kind !== 'ai') return;
  try {
    const game = await api.aiGame(subject.id);
    // Only one game goes on at a time.
    if (game.status === 'playing' && !(await tellAiGame(game.id, 'pause'))) return;
    await startAiGame({ white: color === 'white' ? 'you' : game.white.id, black: color === 'black' ? 'you' : game.black.id, effort: game.effort, from: { id: game.id, ply: line.cursor } });
  } catch (error) {
    failed(error);
  }
}

// ---------- the talk ----------

/** Asks about the board on show. From a page of the library that starts a thread. False while the coach is answering. */
export function ask(words: string, pressed = false): boolean {
  if (!words.trim()) return false;
  const space = workspace.get();
  if (space.library === 'ai' && pairUp(words)) return true;
  if (threads.isLooking(space) && isAboutShown(space, words)) settle();
  else if (space.library !== null) update((before) => ({ ...threads.newThread(before, { thread: newThreadId(), board: newId() }, now()), draft: '' }));
  // A position or the moves that a question names are on the board before the answer is there, and the coach sees them too.
  const fen = fenIn(words);
  if (fen && fen !== shownFen(workspace.onShow())) addToThread(positionBoard(newId(), fen));
  if (fen && withoutFen(words) === '') {
    write('');
    return true;
  }
  const line = !fen && threads.isBlank(workspace.onShow()) ? lineIn(words) : null;
  if (line) addToThread(positionBoard(newId(), line.start, { line: { ...lineFrom(line.start, line.moves, 'engine'), cursor: line.moves.length } }));
  return askIn(workspace.get().active, words, pressed);
}

/** What is typed at this place. Whoever begins to write has stopped the coach. */
export function write(draft: string) {
  update((space) => (space.library ? { ...space, draft } : threads.changeThread(space, space.active, (thread) => (thread.draft === draft ? thread : { ...thread, draft, later: false }))));
  if (draft !== '') change((board) => hold(pauseShow(board)));
}

/** What is written goes to the coach when the answer that is on its way is there. */
export const askNext = () => askLater(workspace.active().id);

/** An answer that was pressed. Some of them the app starts by itself. */
export function choose(choice: Choice) {
  const { start, begins } = choice;
  if (!start && !begins) return void ask(choice.message, true);
  const { id, choices } = workspace.active();
  tell(id, [mine(choice.message)], { choices: leftAfter(choices, choice) });
  void beginIn(id, choice, choices);
}

export const stop = () => stopIn(workspace.active().id);
export const askAgain = () => retryIn(workspace.active().id);
export const hear = (turn: number, heard: Heard | null) => hearIn(workspace.active().id, turn, heard);

const show = (made: Show | null) => {
  if (made) change((board) => startShow(board, made));
};

/** What Stockfish would have played instead of a move of the game. */
export const showBest = (ply: number) => {
  const review = reviewOf(workspace.onShow());
  change((board) => tellBetter(board, ply));
  show(review && bestShow(review, ply, plays()));
};

/** What the move that was tried in place of the game's runs into. */
export const showTried = () => {
  const board = workspace.onShow();
  show(board.trial?.judged ? triedShow(board, board.trial.judged, plays()) : null);
};

/** What the last wrong try at the puzzle runs into. */
export const showMiss = () => {
  const miss = missOf(workspace.onShow());
  const answer = miss && peek<WrongMoveAnswer>(missKey(miss));
  show(miss && answer && missShow(miss.fen, answer, plays()));
};

/** The answer to the puzzle that ended with another good move of the player's. */
export const showSolution = () => {
  const puzzle = sessionOf(workspace.onShow())?.puzzle;
  show(puzzle?.phase === 'good' ? solutionShow(puzzle, plays()) : null);
};

/** What the coach put on the board, once more. */
export const showEvent = (event: BoardEvent) => change((board) => laidOver(board, event, plays()));

/** The same, standing still after so many of its moves. A question of the coach's has nothing to stand in the middle of. */
export const showEventAt = (event: BoardEvent, at: number) =>
  change((board) => {
    const over = laidOver(board, event, false);
    return over.show ? go(over, at) : over;
  });

/** The position after a move in the words, laid over the board. `at` is how many of the moves are played. */
export const showMoves = (start: string, moves: readonly Pick<LineMove, 'uci' | 'san'>[], at: number) =>
  change((board) => {
    const made = makeShow({ kind: 'line', title: '', start, steps: moves.map(({ uci, san }) => ({ uci, san, says: null, attacks: [], cp: null })), until: moves.length }, false);
    return startShow(board, { ...made, at: Math.min(at, made.steps.length) });
  });

/** What the last wrong try in a lesson runs into, over the step. */
export function showTry() {
  const { subject, line } = workspace.onShow();
  if (subject.kind === 'walk' && subject.reply) show(replyShow(endFen(line), subject.reply, plays()));
}
