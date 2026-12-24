// What the board is about, on the yellow copy: the two sides with what they took and their clocks, the moves between them,
// what Stockfish thinks, and how the game went. For a set of puzzles it has their list, and for a lesson its parts.
import type { AiGame, GameReview } from '@/api/types';

import { hasSides } from '../board/sides';
import { SideLine } from '../board/SideLine';
import { gradesFor, sentenceFor } from '../board/plies';
import { Chapters, Graph, Tally } from '../board/Slot';
import { chaptersOf, courseOfAiGame, courseOfGame, slotOf, tallyOf, tallyToCome } from '../board/slots';
import { useAppearance } from '../appearance';
import { goPart, goTo, openPuzzleAt, stepTo } from '../drive/actions';
import { useAiGame, useReview } from '../drive/data';
import { analysisOf, useEngine } from '../engine/engine';
import { gradeOf, type Grade } from '../reviewModel';
import { other, type Board } from '../store/model';
import { conceals } from '../store/status';
import { useBoard } from '../store/workspace';
import { branchOf } from './branch';
import { MoveRows } from './MoveRows';
import { Stockfish } from './Stockfish';

export function Scoresheet() {
  const board = useBoard();
  const { data: review } = useReview(board);
  const { data: ai } = useAiGame(board);
  const slot = slotOf(board);
  const sides = hasSides(board);
  return (
    <div className="score-in">
      {slot === 'tally' || slot === 'chapters' ? <About board={board} /> : null}
      {sides ? <SideLine side={other(board.orientation)} /> : null}
      <Moves board={board} review={review} ai={ai} />
      {sides ? <SideLine side={board.orientation} /> : null}
      <Stockfish />
      {slot === 'graph' ? <Course board={board} review={review} ai={ai} /> : null}
    </div>
  );
}

function Moves({ board, review, ai }: { readonly board: Board; readonly review: GameReview | null; readonly ai: AiGame | null }) {
  const labels = (ai?.moves ?? []).map((move): Grade | null => (move.label ? gradeOf({ label: move.label, mark: null }) : null));
  return <MoveRows line={board.line} branch={branchOf(board)} gradeAt={gradesFor({ ...board, trial: null, show: null }, review, labels)} tried={gradesFor(board, review, labels)} sentence={sentenceFor(board)} onGo={goTo} onTried={stepTo} />;
}

/** The puzzles of a set, or the parts of a lesson. */
function About({ board }: { readonly board: Board }) {
  const { subject } = board;
  if (subject.kind === 'walk') return <div className="about-it">{subject.walk ? <Chapters chapters={chaptersOf(subject.walk)} onGo={goPart} /> : null}</div>;
  if (subject.kind !== 'puzzles') return null;
  const tally = subject.session ? tallyOf(subject.session) : subject.waits ? tallyToCome(subject.count) : null;
  // Its place is there before a set that is read again is.
  return tally ? <Tally {...tally} onOpen={openPuzzleAt} /> : <div className="the-set" />;
}

/** Its place is there before the game is, so that nothing moves when that comes. */
function Course({ board, review, ai }: { readonly board: Board; readonly review: GameReview | null; readonly ai: AiGame | null }) {
  const { cursor } = board.line;
  if (board.subject.kind === 'ai') return <div className="course">{ai ? <AiCourse board={board} ai={ai} /> : null}</div>;
  return <div className="course">{review && review.moves.length > 0 ? <Graph course={courseOfGame(review)} orientation={board.orientation} ply={cursor} onSeek={goTo} /> : null}</div>;
}

/** A game that is still going on has only what Stockfish has found here. */
function AiCourse({ board, ai }: { readonly board: Board; readonly ai: AiGame }) {
  const engine = useEngine();
  const { lines } = useAppearance();
  const { moves, cursor } = board.line;
  // Who plays in it is not told how they stand.
  const found = conceals(board) ? [] : moves.map(({ fen }) => (analysisOf(engine, fen, lines) ?? analysisOf(engine, fen))?.lines[0]?.cp ?? null);
  return <Graph course={courseOfAiGame(ai, found)} orientation={board.orientation} ply={cursor} onSeek={goTo} />;
}
