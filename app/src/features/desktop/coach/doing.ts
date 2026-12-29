// What pressing an answer does: the app does it by itself where it can, and the coach is asked where it cannot.
import { api } from '@/api/client';
import type { AppPlace, BoardEvent, BrilliantLine, BrilliantWhy, Color, Path, TrainingOptions, TrainingSetRequest } from '@/api/types';
import type { AssistantItem, AssistantPart, UserItem } from '@/features/chat/chatReducer';
import { localId } from '@/lib/ids';

import { newGame, newGameForTwo, setUp } from '../board/play/open';
import { choose, drillLine, endAiGame, goOn, goTo, keepPlaying, leaveIt, noWarnings, openSet, playOnBoard, playStockfish, retry, showBest, showBoard, showLine, showMiss, showSolution, showTried, showTry, takeBack, visit } from '../drive/actions';
import { keepPasted } from '../drive/keep';
import { begin } from '../drive/path';
import { isComing } from '../drive/results';
import { openWhenMade } from '../drive/sets';
import { messageOf, tell } from '../drive/walks';
import { engine } from '../engine/engine';
import { startJob } from '../jobs';
import { teachPress } from '../library/teach';
import { invalidate, peek } from '../resource';
import { boardForCoach } from '../store/forCoach';
import { shownFen } from '../store/line';
import type { Board, Thread } from '../store/model';
import { titleOf } from '../store/names';
import { setBoard } from '../store/subjects';
import { putBoard, touch } from '../store/threads';
import { newId, workspace } from '../store/workspace';
import { showToast } from '../toast';
import { afterSet, type Act, type Offer, type Sacrifice } from './offers';

/** Presses that wait for the server, by their thread: a second one waits for the first. */
const busy = new Set<string>();

async function alone(thread: string, work: () => Promise<void>) {
  if (busy.has(thread)) return;
  busy.add(thread);
  try {
    await work();
  } catch (error) {
    showToast(messageOf(error), { tone: 'error' });
  } finally {
    busy.delete(thread);
  }
}

/** Puzzles that follow from what is on the board, on a board beside it. */
const puzzlesOf = (thread: string, request: TrainingSetRequest) =>
  alone(thread, async () => {
    const { id, title } = await api.makeTrainingSet(request);
    invalidate('sets');
    workspace.update((space) => touch(putBoard(space, thread, setBoard(newId(), id, title)), thread, Date.now()));
  });

/** Puzzles that come back begin in a thread of their own: in this one the coach can have said how they go. */
const puzzlesAgain = (thread: string, request: TrainingSetRequest) => alone(thread, () => openWhenMade(() => api.makeTrainingSet(request), openSet));

function lineEvent({ line, comment }: BrilliantLine, fen: string, orientation: Color): BoardEvent {
  return {
    id: localId('e'),
    kind: 'line',
    fen,
    orientation,
    caption: comment,
    arrows: [],
    highlights: [],
    moves: line.map(({ uci, san, says }) => ({ uci, san, note: says })),
    prompt: null,
    answers: [],
    answer_kind: null,
  };
}

/** Why a sacrifice works: each way to take it, and what happens when it is left alone, with its line on the board. */
function brilliantParts({ comment, fen, if_taken, if_refused }: BrilliantWhy, orientation: Color): readonly AssistantPart[] {
  const text = (words: string): AssistantPart => ({ kind: 'text', id: localId('p'), text: words });
  return [text(comment), ...[...if_taken, ...(if_refused ? [if_refused] : [])].flatMap((one) => [{ kind: 'board', id: localId('p'), event: lineEvent(one, fen, orientation) } as const, text(one.comment)])];
}

/** Asked and answered in the talk like anything else, only that Stockfish is asked and not the coach. */
const whyBrilliant = (thread: Thread, board: Board, words: string, { fen, uci, before }: Sacrifice) =>
  alone(thread.id, async () => {
    const now = new Date().toISOString();
    const asked: UserItem = { kind: 'user', id: localId('u'), text: words, createdAt: now, board: boardForCoach(board, thread) };
    const answer: AssistantItem = { kind: 'assistant', id: localId('s'), createdAt: now, status: 'streaming', parts: [{ kind: 'tool', id: localId('p'), toolId: '', name: 'why_brilliant', label: 'Trying every way to take it', status: 'running', summary: null }] };
    const put = (items: Parameters<typeof tell>[1]) => tell(thread.id, items);
    put([asked, answer]);
    try {
      put([{ ...answer, status: 'done', parts: brilliantParts(await api.whyBrilliant(fen, uci, before), board.side) }]);
    } catch (error) {
      put([{ ...answer, status: 'done', parts: [{ kind: 'text', id: localId('p'), text: messageOf(error) }] }]);
    }
  });

/** What the last try on the board runs into, whatever it was a try at. */
function happens({ subject, trial }: Board) {
  if (trial) showTried();
  else if (subject.kind === 'walk') showTry();
  else showMiss();
}

const tellGame = (what: 'resume' | 'stop') => (what === 'stop' ? endAiGame() : goOn());

function act(one: Act, words: string, at: Element) {
  const thread = workspace.active();
  const board = workspace.onShow();
  switch (one.kind) {
    case 'go': return goTo(one.ply);
    case 'again': return retry(one.ply);
    case 'better': return showBest(one.ply);
    case 'puzzles': return void puzzlesOf(thread.id, { game_id: one.game });
    case 'idea': return void puzzlesOf(thread.id, { count: 10, pattern: one.pattern, source: 'mix', just_seen: { game_id: one.game, ply: one.ply } });
    case 'look': return void startJob({ kind: 'game', game: one.game }, titleOf(thread));
    case 'keep': return void alone(thread.id, () => keepPasted(board));
    case 'opening': return teachPress({ opening: one.name }, one.title).run(at);
    case 'move': return playOnBoard(one.uci);
    case 'play': return playStockfish({ fen: shownFen(board), color: board.side });
    case 'games': return visit('games');
    case 'progress': return visit('progress');
    case 'newSet': return visit('puzzles', 'new');
    case 'takeBack': return takeBack();
    case 'letStand': return leaveIt();
    case 'noWarnings': return noWarnings();
    case 'start': return engine.retry();
    case 'happens': return happens(board);
    case 'solution': return showSolution();
    case 'playOn': return keepPlaying();
    case 'brilliant': return void whyBrilliant(thread, board, words, one.move);
    case 'board': return showBoard(one.id);
    case 'tell': return tellGame(one.what);
    case 'teach': return teachPress({ note: one.note }, one.title, { fen: shownFen(board), orientation: board.orientation }).run(at);
    case 'drill': return drillLine(one.line);
    case 'line': return showLine(one.lesson, one.line);
    case 'lesson': return visit('lessons', one.id);
    case 'path': return begin(one.what, (request) => void ('again' in request && request.again ? puzzlesAgain : puzzlesOf)(thread.id, request));
  }
}

function goThere(place: AppPlace) {
  if (place === 'new_game') newGame();
  else if (place === 'game_for_two') newGameForTwo();
  else if (place === 'set_up') setUp();
  else visit(place);
}

/** `at` is what was pressed. A lesson asks there how it should go. */
export function press(offer: Offer, at: Element) {
  if (offer.act) act(offer.act, offer.message, at);
  else if (offer.open) goThere(offer.open);
  else choose(offer);
}

/** The light button after a set, by what is known now. Nothing while that is not known. */
export function goOnAfterSet() {
  const next = afterSet(workspace.onShow(), { again: peek<TrainingOptions>('sets:training')?.again ?? null, path: peek<Path>('path'), coming: isComing() }, workspace.active());
  if (next) press(next, document.body);
}
